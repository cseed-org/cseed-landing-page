import {
  canonicalEmail,
  PERSON_FIELDS,
  validateMembership,
  ValidationError,
} from './appropriateness.js';
import {
  confirmSignup,
  deleteExpiredSignups,
  emailCheckOff,
  requestConfirmation,
  requireEmailCheckConfig,
} from './email-check.js';
import { verifyTurnstile } from './turnstile.js';
import { exportMemberNames, dispatchMemberWall } from './member-wall.js';
import { handleDiscordBot, isDiscordBotRoute } from './discord-bot.js';
import { handleNotionWebhook } from './notion-webhook.js';
import { readBody } from './request-body.js';
import { handleSproutClicks } from './sprout-clicks.js';

const MAX_BYTES = 16 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readPayload(request) {
  if (!request.body) throw new RequestError(400, 'A JSON body is required.');
  const bytes = await readBody(request, MAX_BYTES);
  if (!bytes) throw new RequestError(413, 'The submission is too large.');
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new RequestError(400, 'The body must be valid JSON.');
  }
}

export default {
  // A delayed invocation must still use its scheduled time to select PDT or PST.
  async scheduled(event, env) {
    // Before the hour check, and never in the way of the rebuild below.
    try {
      await deleteExpiredSignups(env);
    } catch {
      console.error('signup_cleanup_failed: check D1 and its migrations');
    }
    const hour = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(event.scheduledTime));
    if (hour !== '07') return;
    // Accepting yesterday's hook does not prove that deployment succeeded.
    await dispatchMemberWall(env);
  },
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/internal/member-names') return exportMemberNames(request, env);
    if (pathname === '/internal/notion-webhook') return handleNotionWebhook(request, env);
    if (isDiscordBotRoute(pathname, env)) return handleDiscordBot(request, env);
    if (pathname === '/api/sprout-clicks') return handleSproutClicks(request, env);
    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
    const headers = {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      Vary: 'Origin',
    };
    const reply = (status, body, extra = {}) =>
      new Response(JSON.stringify(body), { status, headers: { ...headers, ...extra } });

    // With the email check off, the confirm route doesn't exist.
    const checkEmail = !emailCheckOff(env);
    const confirming = checkEmail && pathname === '/api/membership/confirm';
    if (pathname !== '/api/membership' && !confirming) {
      return reply(404, { error: 'Not found.' });
    }
    if (!origin || !allowed.includes(origin)) {
      return reply(403, { error: 'Origin not allowed.' });
    }
    headers['Access-Control-Allow-Origin'] = origin;
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '600',
        },
      });
    }
    if (request.method !== 'POST') {
      return reply(405, { error: 'Use POST.' }, { Allow: 'POST, OPTIONS' });
    }
    if (env.SUBMISSIONS_ENABLED !== 'true') {
      return reply(503, { error: 'Submissions are temporarily unavailable.' });
    }

    try {
      // Missing security bindings fail closed; no bypass for development.
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return reply(403, { error: 'Unable to accept this request.' });
      const perIp = await env.SUBMISSION_LIMITER.limit({ key: confirming ? `confirm:${ip}` : ip });
      if (!perIp.success) {
        return reply(
          429,
          { error: 'Please wait a minute before trying again.' },
          { 'Retry-After': '60' },
        );
      }
      const total = await env.TOTAL_LIMITER.limit({ key: confirming ? 'confirm' : 'membership' });
      if (!total.success) {
        return reply(
          429,
          { error: 'Please wait a minute before trying again.' },
          { 'Retry-After': '60' },
        );
      }
      if (
        request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !==
        'application/json'
      ) {
        return reply(415, { error: 'Send application/json.' });
      }
      if (checkEmail) requireEmailCheckConfig(env);
      const raw = await readPayload(request);
      if (confirming) {
        const confirmed = await confirmSignup(env, raw?.token);
        return confirmed
          ? reply(201, { ok: true, name: confirmed.name })
          : reply(400, {
              error: "This link doesn't work. It may have expired or already been used.",
            });
      }
      const payload = validateMembership(raw);
      if (!(await verifyTurnstile(raw.turnstile_token, ip, origin, env))) {
        return reply(403, { error: 'Please complete a fresh bot verification and try again.' });
      }

      if (checkEmail) {
        await requestConfirmation(env, ctx, payload);
        return reply(202, { ok: true, confirmation_required: true });
      }

      // One member per school address. A retry (same ID) or a second sign-up with
      // an address that already belongs to a member gets the same success reply
      // and writes nothing, so the form never reveals who has joined.
      const emails = [
        ...new Set(
          [payload.uw_email, payload.cs_email].filter(Boolean).map((e) => canonicalEmail(e)),
        ),
      ];
      const claimed = () =>
        env.DB.prepare(
          `SELECT 1 AS found FROM Member_identities WHERE email IN (${emails.map(() => '?').join(', ')})`,
        )
          .bind(...emails)
          .first();
      if (await claimed()) return reply(201, { ok: true });

      // The UUID is retained by the browser for retries. All inserts are atomic
      // and repeated requests with the same ID cannot create additional members.
      const id = payload.submission_id;
      const now = new Date().toISOString();
      const identities = emails.map((email) =>
        env.DB.prepare('INSERT INTO Member_identities (email, person_id) VALUES (?, ?)').bind(
          email,
          id,
        ),
      );
      let results;
      try {
        results = await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO People (
          person_id, uw_email, first_name, last_name, preferred_name, major,
          grad_year, pronouns, demographics, cs_email, campus, join_date,
          agreed_to_membership_agreement, has_been_cseed_officer
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)
        ON CONFLICT(person_id) DO NOTHING`,
          ).bind(id, ...PERSON_FIELDS.map((key) => payload[key] ?? null), now),
          env.DB.prepare(
            `INSERT INTO Membership_submissions
          (submission_id, person_id, payload_json, received_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(submission_id) DO NOTHING`,
          ).bind(id, id, JSON.stringify(payload), now),
          ...identities,
        ]);
      } catch (error) {
        // Two sign-ups for one address at the same moment: the other one won.
        if (await claimed()) return reply(201, { ok: true });
        throw error;
      }
      if (results.some((result) => !result.success)) throw new Error('Write failed');
      // The database trigger marks the wall pending; the daily cron rebuilds the site.
      return reply(201, { ok: true });
    } catch (error) {
      if (error instanceof ValidationError) return reply(400, { error: error.message });
      if (error instanceof RequestError) return reply(error.status, { error: error.message });
      // Fixed diagnostic only: never log payloads, emails, IPs, or raw exceptions.
      console.error(
        checkEmail
          ? 'membership_submission_failed: check verification, limiter bindings, D1, EMAIL_CHECK_ENABLED, EMAIL_FROM and RESEND_API_KEY'
          : 'membership_submission_failed: check verification, limiter bindings and D1',
      );
      return reply(503, { error: 'Unable to save your submission. Please try again.' });
    }
  },
};
