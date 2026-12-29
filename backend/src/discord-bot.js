import { canonicalEmail, isAddressAt, SCHOOL_DOMAINS } from './appropriateness.js';
import { hasBearerToken } from './bearer.js';
import { wallName } from './member-wall.js';
import { readBody } from './request-body.js';

/* What the public Discord bot may ask about members, and nothing more: which member an address
   belongs to, which members still exist, one member's display name, and which member a Discord
   account was stored for. With a second secret it may store those accounts. See "Discord bot" in
   backend/README.md. */

// Member IDs from before the current sign-up are 71 characters; newer ones are 36. Every ID that
// member-id returns must be accepted back.
const MAX_ID_LENGTH = 128;
// Fits the largest requests: 50 links with such IDs and 32 four-byte characters per username come
// to 16,061 bytes (100 IDs in members-present: 13,115).
const MAX_BYTES = 16 * 1024;
const MAX_IDS = 100;
const MAX_LINKS = 50;
const LINKS_PATH = '/internal/discord-bot/links';

// Sign-up's own address rule, checked before canonicalEmail() drops a +tag and hides what was in
// it. ASCII first: some other letters lowercase to ASCII ones (the Kelvin sign becomes "k"), so an
// address that isn't a member's could otherwise be taken for one that is.
const isSchoolAddress = (email) =>
  /^[!-~]+$/.test(email) &&
  Object.values(SCHOOL_DOMAINS).some((domain) => isAddressAt(email.toLowerCase(), domain));

const isId = (value) =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;

const isDiscordId = (value) => typeof value === 'string' && /^[0-9]{17,20}$/.test(value);

const isLink = (link) =>
  isId(link?.memberId) &&
  isDiscordId(link.discordId) &&
  typeof link.username === 'string' &&
  // No control characters or broken Unicode.
  /^[^\p{Cc}\p{Cs}]{1,32}$/u.test(link.username);

// The reply never says which members exist, or whether anything changed.
async function saveLinks(body, env) {
  const links = body?.links;
  if (!Array.isArray(links) || !links.length || links.length > MAX_LINKS || !links.every(isLink))
    return null;
  // One account per member and one member per account, or the order would decide who wins.
  for (const key of ['memberId', 'discordId'])
    if (new Set(links.map((link) => link[key])).size !== links.length) return null;
  const json = JSON.stringify(links);
  const results = await env.DB.batch([
    // A new account replaces the member's old one. An account the member already has replaces
    // nothing: after a merge a member can have two, and the bot's regular resend of one must not
    // delete the other (the dashboard could then not undo the merge).
    env.DB.prepare(
      `DELETE FROM Member_discord WHERE EXISTS (
         SELECT 1 FROM json_each(?) AS link
         WHERE link.value ->> 'memberId' = Member_discord.person_id
           AND NOT EXISTS (
             SELECT 1 FROM Member_discord AS kept
             WHERE kept.discord_id = link.value ->> 'discordId'
               AND kept.person_id = link.value ->> 'memberId'
           )
       )`,
    ).bind(json),
    // Skips unknown members, and never writes a row that wouldn't change.
    env.DB.prepare(
      `INSERT INTO Member_discord (discord_id, person_id, username)
       SELECT link.value ->> 'discordId', People.person_id, link.value ->> 'username'
       FROM json_each(?) AS link JOIN People ON People.person_id = link.value ->> 'memberId'
       WHERE true
       ON CONFLICT(discord_id) DO UPDATE
       SET person_id = excluded.person_id, username = excluded.username
       WHERE person_id != excluded.person_id OR username != excluded.username`,
    ).bind(json),
  ]);
  if (results.some((result) => !result.success)) throw new Error('Write failed');
  return { ok: true };
}

// Each takes the request's JSON and returns the reply, or null when the JSON has the wrong shape.
const ROUTES = new Map([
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
  [LINKS_PATH, saveLinks],
  [
    '/internal/discord-bot/account-members',
    async (body, env) => {
      const ids = body?.discordIds;
      if (!Array.isArray(ids) || !ids.length || ids.length > MAX_IDS || !ids.every(isDiscordId))
        return null;
      if (new Set(ids).size !== ids.length) return null;
      // The bot allows one account per member, so it can't use either account of a merged member.
      // A duplicate row keeps its own ID, for the reason in member-id.
      const { success, results } = await env.DB.prepare(
        `SELECT discord_id, person_id FROM Member_discord AS asked
         WHERE discord_id IN (SELECT value FROM json_each(?))
           AND NOT EXISTS (
             SELECT 1 FROM Member_discord AS other
             WHERE other.person_id = asked.person_id AND other.discord_id != asked.discord_id
           )`,
      )
        .bind(JSON.stringify(ids))
        .all();
      // Never let a failed read look like accounts without a member.
      if (!success) throw new Error('Lookup failed');
      return {
        links: results.map((row) => ({ discordId: row.discord_id, memberId: row.person_id })),
      };
    },
  ],
]);

// Writing has its own secret, so a leaked lookup secret can't write.
const secretFor = (pathname, env) =>
  pathname === LINKS_PATH ? env.DISCORD_BOT_LINK_TOKEN : env.DISCORD_BOT_LOOKUP_TOKEN;

/** Without its secret a route doesn't exist: the router answers as for any unknown path. */
export function isDiscordBotRoute(pathname, env) {
  return ROUTES.has(pathname) && Boolean(secretFor(pathname, env));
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
    const { pathname } = new URL(request.url);
    if (!(await hasBearerToken(request, secretFor(pathname, env)))) {
      return reply(401, { error: 'Unauthorized.' });
    }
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

    const answer = await ROUTES.get(pathname)(body, env);
    return answer ? reply(200, answer) : reply(400, { error: 'Invalid request.' });
  } catch {
    // Fixed diagnostic only: never log addresses, IDs, names or raw exceptions.
    console.error('discord_bot_lookup_failed: check D1 and DISCORD_BOT_LIMITER');
    return reply(503, { error: 'Lookup unavailable.' });
  }
}
