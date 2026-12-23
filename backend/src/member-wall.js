import { requestSiteBuild } from './deploy-hook.js';
import { isBlocked } from './greeting.js';

const clean = (text) => (text ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();

// A member's name as the wall shows it, or null when a blocked word keeps it off. Confirming a
// sign-up returns the same string, so a new member's own copy matches the later real entry.
export function wallName({ preferred_name, first_name, last_name }) {
  const given = clean(preferred_name) || clean(first_name);
  const last = clean(last_name);
  const name = clean(`${given} ${last}`);
  return name && ![given, last, name].some(isBlocked) ? name : null;
}

// This route deliberately has no CORS support: only the build server consumes it.
export async function exportMemberNames(request, env) {
  const reply = (status, body) =>
    Response.json(body, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  if (request.method !== 'GET') return reply(405, { error: 'Use GET.' });
  if (!env.MEMBER_NAMES_EXPORT_TOKEN) return reply(503, { error: 'Export unavailable.' });
  const supplied = request.headers.get('Authorization') || '';
  const digest = async (value) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  const [actual, expected] = await Promise.all([
    digest(supplied),
    digest(`Bearer ${env.MEMBER_NAMES_EXPORT_TOKEN}`),
  ]);
  let different = 0;
  for (let i = 0; i < actual.length; i++) different |= actual[i] ^ expected[i];
  if (different) return reply(401, { error: 'Unauthorized.' });
  try {
    // Read only the name columns, never whole membership records.
    // Rows that repeat an earlier member's address (migration 0003) stay off the wall.
    const result = await env.DB.prepare(
      'SELECT preferred_name, first_name, last_name FROM People WHERE duplicate_of IS NULL',
    ).all();
    if (!result.success) throw new Error('Export failed');
    const names = [...new Set(result.results.map(wallName).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'en'),
    );
    return reply(200, { names });
  } catch {
    return reply(503, { error: 'Export unavailable.' });
  }
}

export async function dispatchMemberWall(env) {
  await requestSiteBuild(env, 'Member wall');
  // Acceptance is not deployment success. Always try again at the next daily refresh.
  console.info('member_wall_build_accepted: check cseed-site build history for deployment status');
}
