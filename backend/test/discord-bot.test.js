import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { blockedNames } from '../src/greeting.js';

const SECRET = 'synthetic-bot-secret';
const ROUTES = {
  'member-id': { email: 'ada@uw.edu' },
  'members-present': { memberIds: ['ada'] },
  'member-name': { memberId: 'ada' },
};

// Synthetic members, the secret and the limiter in place. `logs` holds everything logged.
function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .sort())
    db.exec(readFileSync(new URL(name, migrations), 'utf8'));
  const person = db.prepare(
    `INSERT INTO People (person_id, uw_email, first_name, last_name, preferred_name, major,
       demographics, join_date, duplicate_of) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const about = ['Private major', 'Private answer'];
  person.run('ada', 'ada@uw.edu', 'Adaline', 'Early', ' Ada ', ...about, '2026-09-01', null);
  // Marked as Ada's duplicate for using her address, but owns a second one.
  person.run('copy', 'ada+x@uw.edu', 'Later', 'Copy', null, ...about, '2026-09-02', 'ada');
  person.run('cy', null, 'Cy', 'Cse', '', ...about, '2026-09-03', null);
  blockedNames.add('zorbla');
  t.after(() => blockedNames.delete('zorbla'));
  person.run('blocked', null, 'Zorbla', 'Example', null, ...about, '2026-09-04', null);
  const identity = db.prepare('INSERT INTO Member_identities (email, person_id) VALUES (?, ?)');
  identity.run('ada@uw.edu', 'ada');
  identity.run('cy@cs.washington.edu', 'cy');
  identity.run('later@cs.washington.edu', 'copy');

  const logs = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'])
    t.mock.method(console, level, (...args) => logs.push(args.join(' ')));
  const queries = [];
  const limited = [];
  const statement = (sql, args = []) => ({
    sql,
    args,
    bind: (...values) => statement(sql, values),
    first: async () => db.prepare(sql).get(...args) ?? null,
  });
  const env = {
    ALLOWED_ORIGINS: 'https://membership.example',
    DISCORD_BOT_LOOKUP_TOKEN: SECRET,
    DISCORD_BOT_LIMITER: {
      limit: async ({ key }) => {
        limited.push(key);
        return { success: true };
      },
    },
    DB: {
      prepare(sql) {
        queries.push(sql);
        return statement(sql);
      },
      batch: async (statements) =>
        statements.map(({ sql, args }) => ({
          success: true,
          results: db.prepare(sql).all(...args),
        })),
    },
  };
  const send = (route, body, { headers = {}, ...options } = {}) =>
    worker.fetch(
      new Request(`https://api.example/internal/discord-bot/${route}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${SECRET}`,
          'Content-Type': 'application/json',
          ...headers,
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
        ...options,
      }),
      env,
    );
  const ask = async (route, body) => {
    const response = await send(route, body);
    assert.equal(response.status, 200, JSON.stringify(body));
    return response.json();
  };
  return { db, env, send, ask, logs, queries, limited };
}

test('member-id finds the member behind an address, whatever its case or +tag', async (t) => {
  const { ask } = setup(t);
  for (const email of ['ada@uw.edu', ' Ada@UW.EDU ', 'ada+club@uw.edu', 'ADA+a+b@uw.edu'])
    assert.deepEqual(await ask('member-id', { email }), { memberId: 'ada' }, email);
  assert.deepEqual(await ask('member-id', { email: 'CY+x@cs.washington.edu' }), { memberId: 'cy' });
});

test('unknown, malformed and non-school addresses all get the same null', async (t) => {
  const { db, ask } = setup(t);
  // Even if a wrong address got into the table, it would not be looked up.
  db.exec("INSERT INTO Member_identities (email, person_id) VALUES ('kay@uw.edu', 'cy')");
  db.exec("INSERT INTO Member_identities (email, person_id) VALUES ('ada@mail.example', 'ada')");
  for (const email of [
    'nobody@uw.edu',
    '',
    'ada',
    '@uw.edu',
    'ada@uw.edu@uw.edu',
    'a da@uw.edu',
    'ada@mail.example',
    'ada@uw.edu.example',
    'ada@cs.uw.edu',
    // The Kelvin sign lowercases to an ordinary "k".
    '\u212aay@uw.edu',
    // Sign-up refuses these too. A mail system could read some of them as two recipients.
    'ada+,mal@uw.edu',
    'ada+;mal@uw.edu',
    'ada+<mal@uw.edu',
    '"ada"@uw.edu',
    '"ada+x"@uw.edu',
    'ada+x..y@uw.edu',
    `ada+${'x'.repeat(61)}@uw.edu`,
    "' OR 1=1 --@uw.edu",
  ])
    assert.deepEqual(await ask('member-id', { email }), { memberId: null }, email);
});

test('an address used by several rows belongs to its owner', async (t) => {
  const { ask } = setup(t);
  assert.deepEqual(await ask('member-id', { email: 'ada+x@uw.edu' }), { memberId: 'ada' });
  assert.deepEqual(await ask('member-name', { memberId: 'copy' }), { name: null });
});

test("a duplicate row's own address never resolves to the member it duplicates", async (t) => {
  const { ask } = setup(t);
  // Whoever typed Ada's address on that row may not be Ada. Following duplicate_of would let
  // them verify as her from their own mailbox.
  assert.deepEqual(await ask('member-id', { email: 'later@cs.washington.edu' }), {
    memberId: 'copy',
  });
});

test('members-present returns the IDs that still exist and the total they are part of', async (t) => {
  const { db, ask } = setup(t);
  assert.deepEqual(await ask('members-present', { memberIds: ['cy', 'gone', 'ada', 'ada'] }), {
    memberIds: ['ada', 'cy'],
    totalMembers: 4,
  });
  assert.deepEqual(await ask('members-present', { memberIds: [] }), {
    memberIds: [],
    totalMembers: 4,
  });
  // Duplicate rows are present and counted, so the list is never longer than the total.
  const everyone = await ask('members-present', { memberIds: ['ada', 'copy', 'cy', 'blocked'] });
  assert.deepEqual(everyone.memberIds.sort(), ['ada', 'blocked', 'copy', 'cy']);
  assert.equal(everyone.totalMembers, 4);
  db.exec('DELETE FROM Member_identities; DELETE FROM People');
  assert.deepEqual(await ask('members-present', { memberIds: ['ada'] }), {
    memberIds: [],
    totalMembers: 0,
  });
});

test('members-present takes 100 full-length IDs and no more', async (t) => {
  const { ask, send, queries } = setup(t);
  const ids = Array.from({ length: 100 }, (_, i) => String(i).padStart(64, '0'));
  assert.deepEqual((await ask('members-present', { memberIds: ids })).memberIds, []);
  queries.length = 0;
  assert.equal((await send('members-present', { memberIds: [...ids, 'ada'] })).status, 400);
  assert.deepEqual(queries, []);
});

test('member-name follows the member wall', async (t) => {
  const { ask } = setup(t);
  assert.deepEqual(await ask('member-name', { memberId: 'ada' }), { name: 'Ada Early' });
  assert.deepEqual(await ask('member-name', { memberId: 'cy' }), { name: 'Cy Cse' });
  for (const memberId of ['blocked', 'gone'])
    assert.deepEqual(await ask('member-name', { memberId }), { name: null }, memberId);
});

test('a missing or wrong secret is refused before anything else happens', async (t) => {
  const { env, send, queries, limited } = setup(t);
  env.MEMBER_NAMES_EXPORT_TOKEN = 'synthetic-export-secret';
  for (const [route, body] of Object.entries(ROUTES))
    for (const Authorization of [
      '',
      'Bearer',
      'Bearer wrong',
      SECRET,
      `Bearer ${SECRET}x`,
      `Bearer ${env.MEMBER_NAMES_EXPORT_TOKEN}`,
    ]) {
      const response = await send(route, body, { headers: { Authorization } });
      assert.equal(response.status, 401, Authorization);
      assert.deepEqual(await response.json(), { error: 'Unauthorized.' });
    }
  assert.deepEqual([queries, limited], [[], []]);
});

test('a secret is refused when any single byte of its digest differs', async (t) => {
  const { send, queries } = setup(t);
  const digest = crypto.subtle.digest.bind(crypto.subtle);
  let flipped = null;
  // "Bearer near" gets the right secret's digest, except for one byte.
  t.mock.method(crypto.subtle, 'digest', async (algorithm, data) => {
    if (new TextDecoder().decode(data) !== 'Bearer near') return digest(algorithm, data);
    const bytes = new Uint8Array(
      await digest(algorithm, new TextEncoder().encode(`Bearer ${SECRET}`)),
    );
    if (flipped !== null) bytes[flipped] ^= 1;
    return bytes.buffer;
  });
  const status = async () =>
    (await send('member-id', ROUTES['member-id'], { headers: { Authorization: 'Bearer near' } }))
      .status;
  assert.equal(await status(), 200);
  queries.length = 0;
  for (flipped = 0; flipped < 32; flipped++) assert.equal(await status(), 401, `byte ${flipped}`);
  assert.deepEqual(queries, []);
});

test('without a configured secret the routes look like any unknown path', async (t) => {
  const { env, send, queries, limited } = setup(t);
  const seen = async (response) => [response.status, [...response.headers], await response.text()];
  for (const value of [undefined, '']) {
    env.DISCORD_BOT_LOOKUP_TOKEN = value;
    const unknown = await seen(await send('nothing-here', {}));
    assert.equal(unknown[0], 404);
    for (const [route, body] of Object.entries(ROUTES))
      for (const Authorization of [`Bearer ${SECRET}`, 'Bearer undefined', 'Bearer '])
        assert.deepEqual(
          await seen(await send(route, body, { headers: { Authorization } })),
          unknown,
        );
  }
  assert.deepEqual([queries, limited], [[], []]);
});

test('only the three exact paths exist', async (t) => {
  const { send } = setup(t);
  for (const route of ['', 'member-id/', 'member-ids', 'constructor'])
    assert.equal((await send(route, ROUTES['member-id'])).status, 404, route);
});

test('other methods are refused, without CORS headers', async (t) => {
  const { send, queries } = setup(t);
  for (const route of Object.keys(ROUTES))
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']) {
      const response = await send(route, undefined, {
        method,
        headers: { Origin: 'https://membership.example' },
      });
      assert.equal(response.status, 405, method);
      assert.equal(response.headers.get('Allow'), 'POST');
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    }
  assert.deepEqual(queries, []);
});

test('wrong content types, oversized and malformed bodies never reach D1', async (t) => {
  const { send, queries } = setup(t);
  for (const [route, body] of Object.entries(ROUTES)) {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', ''])
      assert.equal((await send(route, body, { headers: { 'Content-Type': type } })).status, 415);
    // Streamed, so no Content-Length gives the size away.
    const large = new Blob([JSON.stringify({ ...body, pad: 'x'.repeat(8192) })]).stream();
    assert.equal((await send(route, '', { body: large, duplex: 'half' })).status, 413);
    for (const bad of ['', '{', 'null', '[]', '"ada"', '{}', new Uint8Array([0x22, 0xff, 0x22])])
      assert.equal((await send(route, '', { body: bad })).status, 400, `${route} ${bad}`);
  }
  for (const [route, body] of [
    ['member-id', { email: null }],
    ['member-id', { email: ['ada@uw.edu'] }],
    ['members-present', { memberIds: 'ada' }],
    ['members-present', { memberIds: ['ada', 1] }],
    ['members-present', { memberIds: [''] }],
    ['members-present', { memberIds: ['x'.repeat(65)] }],
    ['member-name', { memberId: 1 }],
    ['member-name', { memberId: '' }],
    ['member-name', { memberId: 'x'.repeat(65) }],
  ])
    assert.equal((await send(route, body)).status, 400, JSON.stringify(body));
  assert.deepEqual(queries, []);
});

test('the limiter counts each route apart, and refusing, failing or missing stops the lookup', async (t) => {
  const { env, send, queries, limited } = setup(t);
  for (const [route, body] of Object.entries(ROUTES)) await send(route, body);
  assert.equal(new Set(limited).size, 3);
  queries.length = 0;
  const failing = async () => {
    throw new Error('limiter down');
  };
  for (const [limiter, status] of [
    [{ limit: async () => ({ success: false }) }, 429],
    [{ limit: async () => ({}) }, 429],
    [{ limit: failing }, 503],
    [undefined, 503],
  ]) {
    env.DISCORD_BOT_LIMITER = limiter;
    for (const [route, body] of Object.entries(ROUTES)) {
      const response = await send(route, body);
      assert.equal(response.status, status);
      assert.equal(response.headers.get('Retry-After'), status === 429 ? '60' : null);
    }
  }
  assert.deepEqual(queries, []);
});

test('the shipped configuration has the limiter and does not hold the secret', () => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(config, /"name": "DISCORD_BOT_LIMITER"/);
  assert.doesNotMatch(config, /"DISCORD_BOT_LOOKUP_TOKEN"/);
  const ids = [...config.matchAll(/"namespace_id": "(\d+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('a database failure is a fixed 503, never "not a member" or "nobody left"', async (t) => {
  const { env, send, logs } = setup(t);
  const failed = async (route) => {
    const response = await send(route, ROUTES[route]);
    assert.equal(response.status, 503, route);
    assert.deepEqual(await response.json(), { error: 'Lookup unavailable.' });
  };
  const { batch } = env.DB;
  env.DB.batch = async (statements) =>
    (await batch(statements)).map((result) => ({ ...result, success: false }));
  await failed('members-present');
  env.DB.prepare = () => {
    throw new Error('private database error for ada@uw.edu');
  };
  for (const route of Object.keys(ROUTES)) await failed(route);
  assert.deepEqual(
    [...new Set(logs)],
    ['discord_bot_lookup_failed: check D1 and DISCORD_BOT_LIMITER'],
  );
});

test('replies hold exactly the documented fields, are not cached, and nothing is logged', async (t) => {
  const { send, logs } = setup(t);
  const expected = {
    'member-id': { memberId: 'ada' },
    'members-present': { memberIds: ['ada'], totalMembers: 4 },
    'member-name': { name: 'Ada Early' },
  };
  for (const [route, body] of Object.entries(ROUTES)) {
    const response = await send(route, body, { headers: { Origin: 'https://membership.example' } });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    assert.deepEqual(await response.json(), expected[route]);
  }
  await send('member-id', { email: 'nobody@uw.edu' });
  await send('member-id', '{"email": "ada@uw.edu"');
  await send('member-id', ROUTES['member-id'], { headers: { Authorization: 'Bearer wrong' } });
  assert.deepEqual(logs, []);
});
