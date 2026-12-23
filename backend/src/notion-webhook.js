import { requestSiteBuild } from './deploy-hook.js';
import { readBody } from './request-body.js';

/* Notion calls this route when something in the workspace changes. It rebuilds the site when
   the change can affect the published journal. Setup steps are in backend/README.md. */

const MAX_BYTES = 256 * 1024;
const NOTION_VERSION = '2026-12-01';
const EVENTS = new Set([
  'page.properties_updated',
  'page.content_updated',
  'page.deleted',
  'page.undeleted',
]);
const TOKEN_FORMAT = /^[\w-]{20,200}$/;

const plainId = (id) => (typeof id === 'string' ? id.replaceAll('-', '').toLowerCase() : '');

function hexToBytes(hex) {
  return Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));
}

/** Checks `X-Notion-Signature`: "sha256=" and the hex HMAC-SHA256 of the raw body. */
async function hasValidSignature(bytes, header, token) {
  const hex = /^sha256=([0-9a-f]{64})$/i.exec(header || '')?.[1];
  if (!hex) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(token),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  // subtle.verify compares in constant time.
  return crypto.subtle.verify('HMAC', key, hexToBytes(hex), bytes);
}

/** Property ids are URL-encoded, and not always the same way. */
function sameProperty(a, b) {
  try {
    return decodeURIComponent(a) === decodeURIComponent(b);
  } catch {
    return a === b;
  }
}

/** Could this event change what the site shows? Edits to drafts can't. */
async function affectsSite(event, env) {
  const page = await journalPage(event.entity.id, env);
  // Moved, or no longer shared: it may have been published until now.
  if (!page) return event.type !== 'page.content_updated';
  const status = page.properties?.Status;
  // A deleted page keeps its properties, so this also covers page.deleted.
  if ((status?.status ?? status?.select)?.name === 'Published') return true;
  if (event.type !== 'page.properties_updated') return false;
  // Not published now. Only a change of Status can have just taken it down.
  const changed = event.data.updated_properties;
  if (!Array.isArray(changed) || !status?.id) return true;
  return changed.some((id) => sameProperty(id, status.id));
}

/** The page with its Status, or null when it is not in the journal any more. */
async function journalPage(pageId, env) {
  if (!/^[0-9a-f]{32}$/.test(plainId(pageId))) return null;
  let response;
  try {
    response = await fetch(
      `https://api.notion.com/v1/pages/${plainId(pageId)}?filter_properties=Status`,
      {
        headers: {
          Authorization: `Bearer ${env.NOTION_TOKEN}`,
          'Notion-Version': NOTION_VERSION,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    throw new Error('Journal: the Notion status check failed or timed out.');
  }
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`Journal: the Notion status check returned HTTP ${response.status}.`);
  }
  let page;
  try {
    page = await response.json();
  } catch {
    throw new Error('Journal: the Notion status check returned an invalid response.');
  }
  return plainId(page?.parent?.data_source_id) === plainId(env.NOTION_JOURNAL_DATA_SOURCE_ID)
    ? page
    : null;
}

/**
 * Notion's one-time verification request arrives before any secret exists, so nothing can
 * prove who sent it. It is kept only while NOTION_WEBHOOK_TOKEN is unset, one row at a time,
 * in D1, where only the Cloudflare account can read it. A forged token is harmless: Notion
 * refuses it on its Verify form, before the owner stores it as the secret.
 */
async function keepVerificationToken(token, env, reply) {
  const { success } = await env.TOTAL_LIMITER.limit({ key: 'notion-webhook-setup' });
  if (!success) return reply(429, { error: 'Try again in a minute.' });
  await env.DB.prepare(
    `INSERT INTO Notion_webhook_setup (singleton, verification_token, received_at)
     VALUES (1, ?, ?)
     ON CONFLICT(singleton) DO UPDATE SET
       verification_token = excluded.verification_token, received_at = excluded.received_at`,
  )
    .bind(token, new Date().toISOString())
    .run();
  console.info('journal_webhook_token_received: see "Journal webhook" in backend/README.md');
  return reply(200, { ok: true });
}

// Server to server: no CORS headers and no Origin check.
export async function handleNotionWebhook(request, env) {
  const reply = (status, body) =>
    Response.json(body, {
      status,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' });

  try {
    const bytes = await readBody(request, MAX_BYTES);
    if (!bytes) return reply(413, { error: 'Too large.' });

    const secret = env.NOTION_WEBHOOK_TOKEN;
    if (
      secret &&
      !(await hasValidSignature(bytes, request.headers.get('X-Notion-Signature'), secret))
    ) {
      return reply(401, { error: 'Unauthorized.' });
    }
    let event;
    try {
      event = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      return reply(400, { error: 'The body must be valid JSON.' });
    }
    if (!secret) {
      const token = event?.verification_token;
      if (typeof token === 'string' && TOKEN_FORMAT.test(token)) {
        return await keepVerificationToken(token, env, reply);
      }
      return reply(503, { error: 'Webhook not configured.' });
    }
    if (!env.NOTION_JOURNAL_DATA_SOURCE_ID || !env.NOTION_TOKEN) {
      throw new Error('Journal: configure NOTION_JOURNAL_DATA_SOURCE_ID and NOTION_TOKEN.');
    }

    const ignored = () => reply(200, { ok: true, rebuild: false });
    if (
      !EVENTS.has(event?.type) ||
      event.entity?.type !== 'page' ||
      plainId(event.data?.parent?.data_source_id) !== plainId(env.NOTION_JOURNAL_DATA_SOURCE_ID)
    ) {
      return ignored();
    }
    if (!(await affectsSite(event, env))) return ignored();

    await requestSiteBuild(env, 'Journal');
    console.info('journal_build_accepted: check cseed-site build history for deployment status');
    return reply(200, { ok: true, rebuild: true });
  } catch (error) {
    // Only this file's and the deploy hook's own fixed messages; never a payload or a raw error.
    const known = error instanceof Error && error.message.startsWith('Journal: ');
    console.error(known ? error.message : 'journal_webhook_failed: check D1 and rate limits');
    // Notion retries anything but a 2xx, with increasing delays for about a day.
    return reply(503, { error: 'Unavailable.' });
  }
}
