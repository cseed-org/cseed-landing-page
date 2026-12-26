import { canonicalEmail, isAddressAt, SCHOOL_DOMAINS } from './appropriateness.js';
import { hasBearerToken } from './bearer.js';
import { wallName } from './member-wall.js';
import { readBody } from './request-body.js';

/* What the public Discord bot may ask about members, and nothing more: which member an address
   belongs to, which members still exist, and one member's display name. See "Discord bot" in
   backend/README.md. */

const MAX_BYTES = 8 * 1024;
const MAX_IDS = 100;

// Sign-up's own address rule, checked before canonicalEmail() drops a +tag and hides what was in
// it. ASCII first: some other letters lowercase to ASCII ones (the Kelvin sign becomes "k"), so an
// address that isn't a member's could otherwise be taken for one that is.
const isSchoolAddress = (email) =>
  /^[!-~]+$/.test(email) &&
  Object.values(SCHOOL_DOMAINS).some((domain) => isAddressAt(email.toLowerCase(), domain));

const isId = (value) => typeof value === 'string' && value.length > 0 && value.length <= 64;

// Each takes the request's JSON and returns the reply, or null when the JSON has the wrong shape.
const LOOKUPS = new Map([
  [
    '/internal/discord-bot/member-id',
    async (body, env) => {
      if (typeof body?.email !== 'string') return null;
      const email = body.email.trim();
      if (!isSchoolAddress(email)) return { memberId: null };
      // Never follow People.duplicate_of from here: a duplicate row may only have typed the other
      // member's address, and would then be verified as them.
      const row = await env.DB.prepare('SELECT person_id FROM Member_identities WHERE email = ?')
        .bind(canonicalEmail(email))
        .first();
      return { memberId: row?.person_id ?? null };
    },
  ],
  [
    '/internal/discord-bot/members-present',
    async (body, env) => {
      const ids = body?.memberIds;
      if (!Array.isArray(ids) || ids.length > MAX_IDS || !ids.every(isId)) return null;
      // One batch, so the list and the total describe the same moment. Both include duplicate rows,
      // because member-id can return one and hiding it would look like someone leaving.
      const results = await env.DB.batch([
        env.DB.prepare(
          'SELECT person_id FROM People WHERE person_id IN (SELECT value FROM json_each(?))',
        ).bind(JSON.stringify(ids)),
        env.DB.prepare('SELECT count(*) AS total FROM People'),
      ]);
      // Never let a failed read look like members who left.
      if (results.some((result) => !result.success)) throw new Error('Lookup failed');
      const [present, count] = results.map((result) => result.results);
      return { memberIds: present.map((row) => row.person_id), totalMembers: count[0].total };
    },
  ],
  [
    '/internal/discord-bot/member-name',
    async (body, env) => {
      if (!isId(body?.memberId)) return null;
      const row = await env.DB.prepare(
        `SELECT preferred_name, first_name, last_name FROM People
         WHERE person_id = ? AND duplicate_of IS NULL`,
      )
        .bind(body.memberId)
        .first();
      return { name: row ? wallName(row) : null };
    },
  ],
]);

/** Without the secret these routes don't exist: the router answers as for any unknown path. */
export function isDiscordBotRoute(pathname, env) {
  return Boolean(env.DISCORD_BOT_LOOKUP_TOKEN) && LOOKUPS.has(pathname);
}

// Server to server: no CORS headers and no Origin check.
export async function handleDiscordBot(request, env) {
  const reply = (status, body, extra = {}) =>
    Response.json(body, {
      status,
      headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra },
    });
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' }, { Allow: 'POST' });

  try {
    if (!(await hasBearerToken(request, env.DISCORD_BOT_LOOKUP_TOKEN))) {
      return reply(401, { error: 'Unauthorized.' });
    }
    const { pathname } = new URL(request.url);
    // After the secret, so strangers can't use up the bot's allowance. Counted per route, so the
    // daily check of all members can't block someone verifying. A missing binding throws: 503.
    const { success } = await env.DISCORD_BOT_LIMITER.limit({ key: pathname });
    if (!success) return reply(429, { error: 'Try again in a minute.' }, { 'Retry-After': '60' });

    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return reply(415, { error: 'Send application/json.' });
    const bytes = await readBody(request, MAX_BYTES);
    if (!bytes) return reply(413, { error: 'Too large.' });
    let body;
    try {
      body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      return reply(400, { error: 'The body must be valid JSON.' });
    }

    const answer = await LOOKUPS.get(pathname)(body, env);
    return answer ? reply(200, answer) : reply(400, { error: 'Invalid request.' });
  } catch {
    // Fixed diagnostic only: never log addresses, IDs, names or raw exceptions.
    console.error('discord_bot_lookup_failed: check D1 and DISCORD_BOT_LIMITER');
    return reply(503, { error: 'Lookup unavailable.' });
  }
}
