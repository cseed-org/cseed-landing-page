import { canonicalEmail, PERSON_FIELDS } from './appropriateness.js';
import { wallName } from './member-wall.js';
import { sendSignupEmail } from './resend.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const EMAILS_PER_DAY = 3;
const RETRY_WINDOW = 10 * MINUTE;

const iso = (time) => new Date(time).toISOString();

// Off unless "true". Any other value is a typo: refuse sign-ups rather than guess which was meant.
export const emailCheckOff = (env) => (env.EMAIL_CHECK_ENABLED ?? 'false') === 'false';
export function requireEmailCheckConfig(env) {
  if (env.EMAIL_CHECK_ENABLED !== 'true' || !env.RESEND_API_KEY || !env.EMAIL_FROM)
    throw new Error('Missing email check configuration');
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace('=', '');
}

async function hashToken(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Stores the sign-up and emails its address. Members and strangers take the same queries, and
// Resend is called after the reply, so neither the reply nor its timing says who has joined.
export async function requestConfirmation(env, ctx, payload) {
  // Only this address gets confirmed. A second one is ignored here: treating it as known
  // would tell the owner of the first whether the second belongs to a member.
  const email = canonicalEmail(payload.uw_email ?? payload.cs_email);
  const sendId = crypto.randomUUID();
  const token = createToken();
  const tokenHash = await hashToken(token);
  const now = Date.now();
  const results = await env.DB.batch([
    // Reserve the email first, so parallel requests cannot pass the cap together.
    env.DB.prepare(
      `INSERT INTO Signup_emails (send_id, email, submission_id, sent_at)
      SELECT ?, ?, ?, ?
      WHERE (SELECT count(*) FROM Signup_emails WHERE email = ? AND sent_at > ?) < ?
        AND NOT EXISTS (
          SELECT 1 FROM Signup_emails WHERE email = ? AND submission_id = ? AND sent_at > ?
        )`,
    ).bind(
      sendId,
      email,
      payload.submission_id,
      iso(now),
      email,
      iso(now - DAY),
      EMAILS_PER_DAY,
      email,
      payload.submission_id,
      iso(now - RETRY_WINDOW),
    ),
    // Without a new email the previous link has to keep working.
    env.DB.prepare(
      `INSERT OR REPLACE INTO Pending_signups
        (email, token_hash, payload_json, created_at, expires_at)
      SELECT ?, ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM Signup_emails WHERE send_id = ?)
        AND NOT EXISTS (SELECT 1 FROM Member_identities WHERE email = ?)`,
    ).bind(email, tokenHash, JSON.stringify(payload), iso(now), iso(now + DAY), sendId, email),
    env.DB.prepare(
      `SELECT EXISTS (SELECT 1 FROM Signup_emails WHERE send_id = ?) AS send,
        i.email IS NOT NULL AS member, p.preferred_name, p.first_name
      FROM (SELECT 1)
      LEFT JOIN Member_identities AS i ON i.email = ?
      LEFT JOIN People AS p ON p.person_id = i.person_id`,
    ).bind(sendId, email),
  ]);
  if (results.some((result) => !result.success)) throw new Error('Write failed');
  const { send, member, ...stored } = results[2].results[0];
  // A member is greeted by their own record, never by the name just submitted.
  if (send)
    ctx.waitUntil(deliver(env, email, member ? null : token, member ? stored : payload, sendId));
}

async function deliver(env, email, token, person, sendId) {
  if ((await sendSignupEmail(env, email, token, person)) !== 'rejected') return;
  // An email that never left doesn't count towards the address's daily limit.
  try {
    await env.DB.prepare('DELETE FROM Signup_emails WHERE send_id = ?').bind(sendId).run();
  } catch {
    console.error('signup_email_release_failed: check D1');
  }
}

// Turns a pending sign-up into a member. Returns null for a wrong, used or expired token, else
// the new member's name for the wall: null if it's blocked or the address was claimed meanwhile.
export async function confirmSignup(env, token) {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const tokenHash = await hashToken(token);
  const now = iso(Date.now());
  // Not the browser's submission_id: someone could reuse a member's to attach an address to them.
  const id = crypto.randomUUID();
  // D1 runs a batch as one transaction, so a second confirm finds the pending row gone.
  const live = 'FROM Pending_signups AS p WHERE p.token_hash = ? AND p.expires_at > ?';
  const unclaimed = `${live}
    AND NOT EXISTS (SELECT 1 FROM Member_identities AS i WHERE i.email = p.email)`;
  const answers = PERSON_FIELDS.map((field) =>
    // An unconfirmed second address stays in the saved answers, not on the member.
    field === 'cs_email'
      ? `CASE WHEN p.payload_json ->> '$.uw_email' IS NULL THEN p.payload_json ->> '$.cs_email' END`
      : `p.payload_json ->> '$.${field}'`,
  );
  const results = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO People (
        person_id, ${PERSON_FIELDS.join(', ')}, join_date,
        agreed_to_membership_agreement, has_been_cseed_officer
      ) SELECT ?, ${answers.join(', ')}, ?, 1, 0 ${unclaimed}
      RETURNING preferred_name, first_name, last_name`,
    ).bind(id, now, tokenHash, now),
    env.DB.prepare(
      `INSERT INTO Membership_submissions (submission_id, person_id, payload_json, received_at)
      SELECT ?, ?, p.payload_json, p.created_at ${unclaimed}`,
    ).bind(id, id, tokenHash, now),
    env.DB.prepare(
      `INSERT INTO Member_identities (email, person_id) SELECT p.email, ? ${unclaimed}`,
    ).bind(id, tokenHash, now),
    env.DB.prepare(
      'DELETE FROM Pending_signups WHERE token_hash = ? AND expires_at > ? RETURNING 1 AS used',
    ).bind(tokenHash, now),
  ]);
  if (results.some((result) => !result.success)) throw new Error('Write failed');
  if (!results[3].results.length) return null;
  const [person] = results[0].results;
  return { name: person ? wallName(person) : null };
}

export async function deleteExpiredSignups(env) {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM Pending_signups WHERE expires_at <= ?').bind(iso(now)),
    env.DB.prepare('DELETE FROM Signup_emails WHERE sent_at <= ?').bind(iso(now - DAY)),
  ]);
}
