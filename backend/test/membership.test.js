import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { validateMembership } from '../src/appropriateness.js';
import blockedList from '../blocked-names.js';
import { blockedNames, greeting, parseBlockedNames } from '../src/greeting.js';
import { dispatchMemberWall } from '../src/member-wall.js';
import { loadMemberNames } from '../../src/data/member-names.mjs';

const origin = 'https://membership.example';
const payload = () => ({
  submission_id: crypto.randomUUID(),
  first_name: "Synthetic '); DROP TABLE People; --",
  last_name: 'Test',
  uw_email: 'synthetic-test@uw.edu',
  major: 'Testing',
  grad_year: `Spring ${new Date().getUTCFullYear() + 1}`,
  why: 'Synthetic test only',
  code_of_conduct: true,
  turnstile_token: 'synthetic-token',
});

test('cleans both stored records and excludes bot credentials', async (t) => {
  const { send, db } = setup(t);
  assert.equal(
    (
      await send({
        ...payload(),
        first_name: '  Jose\u0301  ',
        uw_email: ' Synthetic-Test@UW.EDU ',
        more: ' hi\r\n there ',
        heard_about: ['Discord', 'Discord'],
      })
    ).status,
    201,
  );
  const person = db.prepare('SELECT * FROM People').get();
  assert.equal(person.first_name, 'José');
  assert.equal(person.uw_email, 'synthetic-test@uw.edu');
  const saved = JSON.parse(
    db.prepare('SELECT payload_json FROM Membership_submissions').get().payload_json,
  );
  assert.equal(saved.first_name, 'José');
  assert.equal(saved.more, 'hi\nthere');
  assert.deepEqual(saved.heard_about, ['Discord']);
  assert.equal(saved.turnstile_token, undefined);
  assert.equal(saved.website, undefined);
});

test('invalid answers and honeypots never reach D1', async (t) => {
  const { send, batches } = setup(t);
  for (const fields of [
    { first_name: '   ' },
    { first_name: 'x'.repeat(101) },
    { why: '' },
    { why: 'x'.repeat(1001) },
    { more: {} },
    { first_name: 'a\u0000b' },
    { more: '<script>alert(1)</script>' },
    { campus: 'Other' },
    { grad_year: 'Spring 1900' },
    { grad_year: 'soon' },
    { major: '' },
    { uw_email: null },
    { photo_consent: 'true' },
    { heard_about: 'Discord' },
    { heard_about: ['unknown'] },
    { heard_about: ['other...'] },
    { heard_other: 'unsolicited' },
    { website: 'https://spam.example' },
    { personal_email: 'test@example.com' },
    { has_been_cseed_officer: true },
  ])
    assert.equal((await send({ ...payload(), ...fields })).status, 400, JSON.stringify(fields));
  assert.equal(batches(), 0);
});

test('verification failures, replay, wrong action/hostname and outages never write', async (t) => {
  const { send, env, batches } = setup(t);
  for (const token of [undefined, '', 123, 'x'.repeat(2049)]) {
    assert.equal((await send({ ...payload(), turnstile_token: token })).status, 403);
  }
  for (const result of [
    { success: false, 'error-codes': ['timeout-or-duplicate'] },
    { success: true, hostname: 'evil.example', action: 'membership' },
    { success: true, hostname: 'membership.example', action: 'other' },
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json(result));
    assert.equal((await send()).status, 403);
  }
  globalThis.fetch.mock.mockImplementation(async () => {
    throw new Error('network');
  });
  assert.equal((await send()).status, 503);
  globalThis.fetch.mock.mockImplementation(async () => new Response('bad', { status: 503 }));
  assert.equal((await send()).status, 503);
  delete env.TURNSTILE_SECRET_KEY;
  assert.equal((await send()).status, 503);
  assert.equal(batches(), 0);
});

test('a fresh verification token can retry an already saved submission', async (t) => {
  const { send, db } = setup(t);
  const used = new Set();
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    assert.equal(url, 'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const data = JSON.parse(options.body);
    assert.equal(data.secret, 'synthetic-secret');
    assert.equal(data.remoteip, '192.0.2.1');
    const success = !used.has(data.response);
    used.add(data.response);
    return Response.json({ success, hostname: 'membership.example', action: 'membership' });
  });
  const data = payload();
  assert.equal((await send(data)).status, 201);
  assert.equal((await send(data)).status, 403);
  assert.equal((await send({ ...data, turnstile_token: 'fresh-token' })).status, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, 1);
});

function setup(t) {
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ success: true, hostname: 'membership.example', action: 'membership' }),
  );
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec('PRAGMA foreign_keys = ON');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(name, migrations), 'utf8'));
  }
  let batches = 0;
  const env = {
    ALLOWED_ORIGINS: origin,
    SUBMISSIONS_ENABLED: 'true',
    TURNSTILE_SECRET_KEY: 'synthetic-secret',
    SUBMISSION_LIMITER: { limit: async () => ({ success: true }) },
    TOTAL_LIMITER: { limit: async () => ({ success: true }) },
    DB: {
      prepare(sql) {
        const statement = (args = []) => ({
          sql,
          args,
          bind: (...values) => statement(values),
          first: async () => db.prepare(sql).get(...args) ?? null,
          all: async () => ({ success: true, results: db.prepare(sql).all(...args) }),
          run: async () => ({ success: true, meta: db.prepare(sql).run(...args) }),
        });
        return statement();
      },
      async batch(statements) {
        batches++;
        db.exec('BEGIN');
        try {
          const results = statements.map(({ sql, args }) => {
            return { success: true, results: db.prepare(sql).all(...args) };
          });
          db.exec('COMMIT');
          return results;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
  };
  const send = (body = payload(), options = {}) =>
    worker.fetch(
      new Request('https://api.example/api/membership', {
        method: 'POST',
        ...options,
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
          ...options.headers,
        },
        body:
          options.method === 'OPTIONS' || options.method === 'GET'
            ? undefined
            : typeof body === 'string'
              ? body
              : JSON.stringify(body),
      }),
      env,
    );
  return { db, env, send, batches: () => batches };
}

test('persists requested columns and cleaned JSON atomically; retries do not duplicate', async (t) => {
  const { db, send } = setup(t);
  const data = {
    ...payload(),
    cs_email: null,
    major: 'Testing',
    campus: 'UW Seattle',
    pronouns: 'they/them',
    demographics: 'Unmodified answer',
    preferred_name: 'Synthetic',
  };
  const response = await send(data);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const person = db.prepare('SELECT * FROM People').get();
  for (const key of [
    'first_name',
    'last_name',
    'uw_email',
    'cs_email',
    'major',
    'campus',
    'pronouns',
    'demographics',
    'preferred_name',
    'grad_year',
  ]) {
    assert.equal(person[key], data[key]);
  }
  assert.equal(person.person_id, data.submission_id);
  assert.equal(person.agreed_to_membership_agreement, 1);
  assert.equal(person.has_been_cseed_officer, 0);
  assert.ok(Number.isFinite(Date.parse(person.join_date)));
  assert.deepEqual(
    JSON.parse(db.prepare('SELECT payload_json FROM Membership_submissions').get().payload_json),
    validateMembership(data),
  );
  assert.equal((await send(data)).status, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM Membership_submissions').get().n, 1);
});

test('protected export returns only deduplicated display names, with preferred-name fallback', async (t) => {
  const { send, env } = setup(t);
  for (const [i, fields] of [
    { first_name: 'Zoe', last_name: 'Test', preferred_name: 'Amy' },
    { first_name: 'Other', last_name: 'Test', preferred_name: 'Amy' },
    { first_name: 'Ben', last_name: 'Example', preferred_name: '' },
  ].entries())
    assert.equal(
      (await send({ ...payload(), uw_email: `synthetic-${i}@uw.edu`, ...fields })).status,
      201,
    );
  const request = (token) =>
    new Request('https://api.example/internal/member-names', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  assert.equal((await worker.fetch(request(), env)).status, 503);
  env.MEMBER_NAMES_EXPORT_TOKEN = 'synthetic-export-secret';
  for (const token of [undefined, 'wrong'])
    assert.equal((await worker.fetch(request(token), env)).status, 401);
  const response = await worker.fetch(request(env.MEMBER_NAMES_EXPORT_TOKEN), env);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { names: ['Amy Test', 'Ben Example'] });
  env.DB.prepare = () => {
    throw new Error('private database error');
  };
  assert.deepEqual(await (await worker.fetch(request(env.MEMBER_NAMES_EXPORT_TOKEN), env)).json(), {
    error: 'Export unavailable.',
  });
});

test('daily rebuild runs at 7am Pacific across both daylight saving transitions', async (t) => {
  const { env } = setup(t);
  env.SITE_DEPLOY_HOOK_URL =
    'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic-hook';
  t.mock.method(console, 'info', () => {});
  let dispatches = 0;
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    assert.equal(url, env.SITE_DEPLOY_HOOK_URL);
    assert.equal(options.method, 'POST');
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, 'manual');
    dispatches++;
    return Response.json({ success: true, result: { build_uuid: 'synthetic-build' } });
  });
  for (const [date, utcHour] of [
    ['2026-01-15', 15],
    ['2026-03-07', 15],
    ['2026-03-08', 14],
    ['2026-03-09', 14],
    ['2026-09-30', 14],
    ['2026-10-31', 14],
    ['2026-11-01', 15],
    ['2026-11-02', 15],
  ]) {
    for (const hour of [14, 15]) {
      const previous = dispatches;
      await worker.scheduled({ scheduledTime: Date.parse(date + 'T' + hour + ':00:00Z') }, env);
      assert.equal(dispatches - previous, hour === utcHour ? 1 : 0, date + ' hour ' + hour);
    }
  }
  assert.equal(dispatches, 8);
});

test('signups wait for the daily rebuild and an accepted hook never suppresses tomorrow', async (t) => {
  const { send, env, db } = setup(t);
  env.SITE_DEPLOY_HOOK_URL =
    'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic-hook';
  t.mock.method(console, 'info', () => {});
  let dispatches = 0;
  let failing = true;
  globalThis.fetch.mock.mockImplementation(async (url) => {
    if (url === env.SITE_DEPLOY_HOOK_URL) {
      dispatches++;
      return failing
        ? new Response(null, { status: 503 })
        : Response.json({ success: true, result: { build_uuid: 'synthetic-build' } });
    }
    return Response.json({ success: true, hostname: 'membership.example', action: 'membership' });
  });
  assert.equal((await send(payload())).status, 201);
  assert.equal(dispatches, 0);
  const run = (date) => worker.scheduled({ scheduledTime: Date.parse(date + 'T14:00:00Z') }, env);
  await assert.rejects(run('2026-09-28'), /HTTP 503/);
  failing = false;
  await run('2026-09-29');
  // Even an old acknowledged revision must not prevent the next day's retry.
  db.exec('UPDATE Member_wall_sync SET dispatched_revision = revision');
  await run('2026-09-30');
  assert.equal(dispatches, 3);
});

test('deploy hook redirects fail without following the target or logging its URL', async (t) => {
  const { env } = setup(t);
  env.SITE_DEPLOY_HOOK_URL =
    'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/private-hook';
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    assert.equal(url, env.SITE_DEPLOY_HOOK_URL);
    assert.equal(options.redirect, 'manual');
    return new Response(null, {
      status: 302,
      headers: { Location: 'https://example.invalid/private-redirect' },
    });
  });
  await assert.rejects(dispatchMemberWall(env), {
    message: 'Member wall: deploy hook returned HTTP 302.',
  });
  assert.equal(globalThis.fetch.mock.callCount(), 1);
});

test('deploy hook failures are actionable without leaking credentials or responses', async (t) => {
  const { env } = setup(t);
  await assert.rejects(dispatchMemberWall(env), /configure SITE_DEPLOY_HOOK_URL/);
  env.SITE_DEPLOY_HOOK_URL = 'https://example.invalid/private-hook';
  await assert.rejects(dispatchMemberWall(env), /configure SITE_DEPLOY_HOOK_URL/);
  env.SITE_DEPLOY_HOOK_URL =
    'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/private-hook';
  for (const response of [
    () => {
      throw new Error(env.SITE_DEPLOY_HOOK_URL);
    },
    () => new Response('private response', { status: 403 }),
    () => new Response('private response'),
    () => Response.json({ success: false, errors: ['private response'] }),
    () => Response.json({ success: true }),
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => response());
    await assert.rejects(dispatchMemberWall(env), (error) => {
      assert.match(error.message, /Member wall:/);
      assert.doesNotMatch(error.message, /private-hook|private response/);
      return true;
    });
  }
});

test('build loader fails closed on private fields, bad responses and missing configuration', async (t) => {
  const config = { url: 'https://api.example/internal/member-names', token: 'synthetic' };
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ names: ['Z Test', 'Amy Test', 'Amy Test'] }),
  );
  assert.deepEqual(await loadMemberNames(config), ['Amy Test', 'Z Test']);
  for (const body of [
    { names: ['A Test'], email: 'private@example.invalid' },
    { names: [{ name: 'A' }] },
    { names: ['<script>'] },
  ]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json(body));
    await assert.rejects(loadMemberNames(config), /Invalid names-only/);
  }
  globalThis.fetch.mock.mockImplementation(
    async () => new Response('private failure', { status: 503 }),
  );
  await assert.rejects(loadMemberNames(config), /Member name export failed/);
  await assert.rejects(loadMemberNames({}), /Configure/);
  await assert.rejects(loadMemberNames({ ...config, url: 'http://api.example' }), /HTTPS/);
  assert.deepEqual(await loadMemberNames({ development: true }), []);
});

test('email domains and agreement are enforced; public intake cannot set officer history', async (t) => {
  const { send, db, batches } = setup(t);
  for (const fields of [
    { uw_email: 'person@example.com' },
    { uw_email: 'person@uw.edu.evil.example' },
    { uw_email: '@uw.edu' },
    { uw_email: 'person@@uw.edu' },
    { cs_email: 'person@uw.edu' },
    { cs_email: 'person@cs.washington.edu.evil.example' },
    { code_of_conduct: false },
    { code_of_conduct: 'true' },
    { code_of_conduct: undefined },
  ]) {
    assert.equal((await send({ ...payload(), ...fields })).status, 400);
  }
  assert.equal(batches(), 0);
  assert.equal(
    (
      await send({
        ...payload(),
        uw_email: null,
        cs_email: 'synthetic-test@CS.WASHINGTON.EDU',
        major: 'Computer Science',
      })
    ).status,
    201,
  );
  assert.equal(
    db.prepare('SELECT has_been_cseed_officer FROM People').get().has_been_cseed_officer,
    0,
  );
  for (const sql of [
    "UPDATE People SET uw_email = 'person@wrong.example'",
    "UPDATE People SET cs_email = 'person@uw.edu'",
    "UPDATE People SET uw_email = 'person@@uw.edu'",
    "UPDATE People SET uw_email = ' person@uw.edu'",
    'UPDATE People SET agreed_to_membership_agreement = 2',
    'UPDATE People SET has_been_cseed_officer = -1',
    "INSERT INTO People (person_id, first_name, last_name, join_date, uw_email) VALUES ('bad', 'Test', 'Only', '2026-01-01', 'person@wrong.example')",
  ])
    assert.throws(() => db.exec(sql));
});

test('initial migration creates membership defaults and graduation history', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(readFileSync(new URL('../migrations/0001_membership.sql', import.meta.url), 'utf8'));
    db.prepare(
      'INSERT INTO People (person_id, first_name, last_name, join_date) VALUES (?, ?, ?, ?)',
    ).run('a', 'Test', 'Only', '2026-01-01');
    const person = db.prepare('SELECT * FROM People').get();
    assert.equal(person.agreed_to_membership_agreement, 0);
    assert.equal(person.has_been_cseed_officer, 0);
    assert.equal(person.personal_email, null);
    assert.equal(db.prepare('SELECT count(*) AS n FROM Membership_submissions').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM Graduation_email_submissions').get().n, 0);
  } finally {
    db.close();
  }
});

test('personal email stays outside membership intake; graduation responses link to people', async (t) => {
  const { send, db } = setup(t);
  assert.equal(
    (await send({ ...payload(), personal_email: 'synthetic@example.invalid' })).status,
    400,
  );
  assert.equal((await send({ ...payload(), has_been_cseed_officer: true })).status, 400);
  const data = payload();
  assert.equal((await send(data)).status, 201);
  assert.equal(db.prepare('SELECT personal_email FROM People').get().personal_email, null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM Graduation_email_submissions').get().n, 0);
  const insert = db.prepare(
    'INSERT INTO Graduation_email_submissions (submission_id, person_id, personal_email) VALUES (?, ?, ?)',
  );
  assert.throws(() => insert.run('orphan', 'missing-person', 'synthetic@example.invalid'));
  insert.run('follow-up-1', data.submission_id, 'synthetic@example.invalid');
  insert.run('follow-up-2', data.submission_id, 'updated@example.invalid');
  const rows = db
    .prepare('SELECT * FROM Graduation_email_submissions ORDER BY submission_id')
    .all();
  assert.equal(rows.length, 2);
  assert.equal(rows[0].person_id, data.submission_id);
  assert.equal(rows[0].personal_email, 'synthetic@example.invalid');
  assert.ok(Number.isFinite(Date.parse(rows[0].submitted_at)));
});

test('failed second insert rolls back person and hides database details', async (t) => {
  const { db, send } = setup(t);
  db.exec('DROP TABLE Membership_submissions');
  const response = await send();
  assert.equal(response.status, 503);
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, 0);
  assert.doesNotMatch(await response.text(), /SQL|table|synthetic/i);
});

test('rejects invalid transport and oversized streamed JSON before database writes', async (t) => {
  const { send, batches } = setup(t);
  for (const [body, options, status] of [
    [payload(), { headers: { Origin: 'https://attacker.example' } }, 403],
    [payload(), { method: 'GET' }, 405],
    [payload(), { headers: { 'Content-Type': 'text/plain' } }, 415],
    ['{broken', {}, 400],
    [[], {}, 400],
    [{ ...payload(), first_name: {} }, {}, 400],
    [{ ...payload(), submission_id: 'bad' }, {}, 400],
    [{ ...payload(), more: 'x'.repeat(16384) }, {}, 413],
  ]) {
    assert.equal((await send(body, options)).status, status);
  }
  assert.equal(batches(), 0);
});

test('preflight, rate limits, kill switch and missing bindings never write', async (t) => {
  const { send, env, batches } = setup(t);
  assert.equal((await send(undefined, { method: 'OPTIONS' })).status, 204);
  env.SUBMISSION_LIMITER.limit = async () => ({ success: false });
  let response = await send();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '60');
  env.SUBMISSION_LIMITER.limit = async () => ({ success: true });
  env.TOTAL_LIMITER.limit = async () => ({ success: false });
  assert.equal((await send()).status, 429);
  env.SUBMISSIONS_ENABLED = 'false';
  assert.equal((await send()).status, 503);
  env.SUBMISSIONS_ENABLED = 'true';
  delete env.SUBMISSION_LIMITER;
  assert.equal((await send()).status, 503);
  assert.equal(batches(), 0);
});

test('all engineering majors can join with a UW email and no CSE email', async (t) => {
  const { send, db } = setup(t);
  const majors = [
    'Computer Science and Engineering',
    'Electrical and Computer Engineering',
    'Computer Science',
    'Computer Engineering',
    'Electrical Engineering',
    'Intended CSE',
  ];
  for (const [i, major] of majors.entries()) {
    const uw_email = `synthetic-${i}@uw.edu`;
    assert.equal((await send({ ...payload(), uw_email, major })).status, 201, major);
  }
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, majors.length);
});

test('one school address is one member, across case, +tags and new submission IDs', async (t) => {
  const { send, db } = setup(t);
  const count = (table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const first = { ...payload(), uw_email: 'Twin@UW.edu' };
  assert.equal((await send(first)).status, 201);
  // Each duplicate gets the same reply as a new member and writes nothing.
  for (const uw_email of ['twin@uw.edu', 'TWIN+again@uw.edu', 'twin+club@UW.EDU']) {
    const response = await send({ ...payload(), uw_email, first_name: 'Impostor' });
    assert.equal(response.status, 201, uw_email);
    assert.deepEqual(await response.json(), { ok: true });
  }
  // Retrying the original submission stays safe too.
  assert.equal((await send({ ...first, turnstile_token: 'retry' })).status, 201);
  assert.equal(count('People'), 1);
  assert.equal(count('Membership_submissions'), 1);
  assert.equal(db.prepare('SELECT first_name FROM People').get().first_name, first.first_name);
  // The stored address is unchanged; only the identity key is canonical.
  assert.equal(db.prepare('SELECT uw_email FROM People').get().uw_email, 'twin@uw.edu');
  assert.deepEqual(
    db
      .prepare('SELECT email FROM Member_identities')
      .all()
      .map((r) => r.email),
    ['twin@uw.edu'],
  );
  // A CSE address that is already a member's cannot be reused with a new UW address.
  assert.equal(
    (await send({ ...payload(), uw_email: 'other@uw.edu', cs_email: 'cse@cs.washington.edu' }))
      .status,
    201,
  );
  assert.equal(
    (await send({ ...payload(), uw_email: 'third@uw.edu', cs_email: 'CSE@cs.washington.edu' }))
      .status,
    201,
  );
  assert.equal(count('People'), 2);
  // The database itself refuses a second person for a claimed address.
  db.exec(
    "INSERT INTO People (person_id, first_name, last_name, join_date) VALUES ('p2', 'X', 'Y', '2026-01-01')",
  );
  assert.throws(() =>
    db.exec("INSERT INTO Member_identities (email, person_id) VALUES ('twin@uw.edu', 'p2')"),
  );
});

test('a sign-up that loses a same-address race still gets success without a second member', async (t) => {
  const { send, env, db } = setup(t);
  const batch = env.DB.batch;
  env.DB.batch = async (statements) => {
    // Another request claims the address between the check and this write.
    db.exec(
      "INSERT INTO People (person_id, first_name, last_name, join_date, uw_email) VALUES ('rival', 'R', 'V', '2026-01-01', 'race@uw.edu')",
    );
    db.exec("INSERT INTO Member_identities (email, person_id) VALUES ('race@uw.edu', 'rival')");
    env.DB.batch = batch;
    return batch(statements);
  };
  assert.equal((await send({ ...payload(), uw_email: 'race@uw.edu' })).status, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, 1);
});

test('migration 0003 keeps existing members and hides later duplicates without deleting them', async (t) => {
  const { db, send, env } = setup(t);
  // Rebuild the schema as production has it before this change, with legacy rows.
  db.exec('PRAGMA foreign_keys = OFF');
  for (const table of [
    'Member_identities',
    'Graduation_email_submissions',
    'Membership_submissions',
    'People',
    'Member_wall_sync',
  ])
    db.exec(`DROP TABLE ${table}`);
  db.exec('PRAGMA foreign_keys = ON');
  const migration = (name) =>
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  migration('0001_membership.sql');
  migration('0002_member_wall.sql');
  const legacy = db.prepare(
    'INSERT INTO People (person_id, first_name, last_name, join_date, uw_email, cs_email) VALUES (?, ?, ?, ?, ?, ?)',
  );
  legacy.run('first', 'Ada', 'Early', '2026-09-01T00:00:00Z', 'ada@uw.edu', null);
  legacy.run('copy', 'Mallory', 'Later', '2026-09-02T00:00:00Z', 'Ada+x@uw.edu', null);
  legacy.run('cse', 'Cy', 'Cse', '2026-09-03T00:00:00Z', null, 'cy@cs.washington.edu');
  db.exec(
    "INSERT INTO People (person_id, first_name, last_name, join_date) VALUES ('officer', 'Olive', 'Officer', '2026-01-01')",
  );
  const revision = db.prepare('SELECT revision FROM Member_wall_sync').get().revision;
  migration('0003_member_identities.sql');
  assert.deepEqual(
    db
      .prepare('SELECT email, person_id FROM Member_identities ORDER BY email')
      .all()
      .map((r) => ({ ...r })),
    [
      { email: 'ada@uw.edu', person_id: 'first' },
      { email: 'cy@cs.washington.edu', person_id: 'cse' },
    ],
  );
  assert.deepEqual(
    db
      .prepare('SELECT person_id, duplicate_of FROM People ORDER BY person_id')
      .all()
      .map((r) => ({ ...r })),
    [
      { person_id: 'copy', duplicate_of: 'first' },
      { person_id: 'cse', duplicate_of: null },
      { person_id: 'first', duplicate_of: null },
      { person_id: 'officer', duplicate_of: null },
    ],
  );
  assert.equal(db.prepare('SELECT revision FROM Member_wall_sync').get().revision, revision + 1);
  env.MEMBER_NAMES_EXPORT_TOKEN = 'synthetic-export-secret';
  const exported = await worker.fetch(
    new Request('https://api.example/internal/member-names', {
      headers: { Authorization: 'Bearer synthetic-export-secret' },
    }),
    env,
  );
  assert.deepEqual((await exported.json()).names, ['Ada Early', 'Cy Cse', 'Olive Officer']);
  // A legacy member's address cannot add another person.
  assert.equal((await send({ ...payload(), uw_email: 'ADA@uw.edu' })).status, 201);
  assert.equal(db.prepare('SELECT count(*) AS n FROM People').get().n, 4);
});

// ---------- Email check (EMAIL_CHECK_ENABLED) ----------

const HOUR = 3600 * 1000;
const RETRY_LATER = { error: 'Unable to save your submission. Please try again.' };

// The switch on, with Resend mocked. `emails` holds what it was asked to send.
function setupEmailCheck(t) {
  const context = setup(t);
  const { db, env } = context;
  Object.assign(env, {
    EMAIL_CHECK_ENABLED: 'true',
    RESEND_API_KEY: 'synthetic-resend-key',
    EMAIL_FROM: 'cseed <membership@mail.example>',
  });
  const emails = [];
  const resend = { reply: () => Response.json({ id: 'synthetic-email' }) };
  globalThis.fetch.mock.mockImplementation(async (url, options) => {
    if (url !== 'https://api.resend.com/emails')
      return Response.json({ success: true, hostname: 'membership.example', action: 'membership' });
    emails.push({ ...JSON.parse(options.body), options });
    return resend.reply();
  });
  const logs = [];
  for (const level of ['log', 'info', 'warn', 'error', 'debug'])
    t.mock.method(console, level, (...args) => logs.push(args.join(' ')));

  const background = [];
  const ctx = { waitUntil: (promise) => background.push(promise) };
  const settle = () => Promise.all(background.splice(0));
  const post = (path, body, headers = {}) =>
    worker.fetch(
      new Request(`https://api.example${path}`, {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '192.0.2.1',
          ...headers,
        },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      env,
      ctx,
    );
  const submit = async (fields = {}) => {
    const response = await post('/api/membership', { ...payload(), ...fields });
    await settle();
    return response;
  };
  const confirm = (token, headers) => post('/api/membership/confirm', { token }, headers);
  const count = (table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const members = () =>
    ['People', 'Membership_submissions', 'Member_identities'].map((table) => count(table));
  return { ...context, emails, resend, logs, ctx, settle, post, submit, confirm, count, members };
}
const tokenIn = (email) => /\/join\/confirm\/#([\w-]+)/.exec(email.text)[1];
const snapshot = async (response) =>
  JSON.stringify([response.status, [...response.headers], await response.text()]);

test('email check off: same replies as before, no email, no pending row, no confirm route', async (t) => {
  for (const value of [undefined, 'false']) {
    await t.test(`EMAIL_CHECK_ENABLED ${value}`, async (t) => {
      const { env, submit, confirm, emails, count, members } = setupEmailCheck(t);
      env.EMAIL_CHECK_ENABLED = value;
      const response = await submit();
      assert.equal(response.status, 201);
      assert.equal(await response.text(), '{"ok":true}');
      assert.deepEqual(members(), [1, 1, 1]);
      assert.equal(count('Pending_signups') + count('Signup_emails') + emails.length, 0);
      const missing = await confirm('x'.repeat(43));
      assert.equal(missing.status, 404);
      assert.deepEqual(await missing.json(), { error: 'Not found.' });
    });
  }
});

test('the shipped configuration has the email check on and holds no key', async (t) => {
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.doesNotMatch(config, /"RESEND_API_KEY"\s*:|\bre_[A-Za-z0-9]/);
  const { env, submit, emails, members } = setupEmailCheck(t);
  for (const name of ['EMAIL_CHECK_ENABLED', 'EMAIL_FROM'])
    env[name] = config.match(new RegExp(`"${name}":\\s*"([^"]+)"`))[1];
  assert.equal((await submit()).status, 202);
  assert.deepEqual(members(), [0, 0, 0]);
  assert.equal(emails[0].from, 'cseed <membership@mail.cseed.co>');
});

test('email check on but misconfigured refuses sign-ups and never adds a member', async (t) => {
  for (const fields of [
    { RESEND_API_KEY: undefined },
    { RESEND_API_KEY: '' },
    { EMAIL_FROM: undefined },
    { EMAIL_CHECK_ENABLED: 'TRUE' },
    { EMAIL_CHECK_ENABLED: '' },
  ]) {
    await t.test(JSON.stringify(fields), async (t) => {
      const { env, submit, emails, count, members } = setupEmailCheck(t);
      Object.assign(env, fields);
      const response = await submit();
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), RETRY_LATER);
      assert.deepEqual(members(), [0, 0, 0]);
      assert.equal(count('Pending_signups') + emails.length, 0);
    });
  }
});

test('a sign-up becomes a member only when its emailed link is confirmed', async (t) => {
  const { db, submit, confirm, emails, count, members } = setupEmailCheck(t);
  const response = await submit({ uw_email: 'New+club@UW.edu', preferred_name: 'Syn', more: 'hi' });
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { ok: true, confirmation_required: true });
  assert.deepEqual(members(), [0, 0, 0]);
  assert.equal(emails.length, 1);
  assert.deepEqual(emails[0].to, ['new@uw.edu'], 'canonical address, without the +tag');

  const token = tokenIn(emails[0]);
  assert.match(token, /^[\w-]{43}$/);
  const pending = db.prepare('SELECT * FROM Pending_signups').get();
  assert.doesNotMatch(JSON.stringify(pending), new RegExp(token), 'only the hash is stored');
  assert.equal(Date.parse(pending.expires_at) - Date.parse(pending.created_at), 24 * HOUR);

  const confirmed = await confirm(token);
  assert.equal(confirmed.status, 201);
  assert.equal(await confirmed.text(), '{"ok":true,"name":"Syn Test"}');
  assert.deepEqual(members(), [1, 1, 1]);
  assert.equal(count('Pending_signups'), 0);
  const person = db.prepare('SELECT * FROM People').get();
  assert.equal(person.uw_email, 'new+club@uw.edu');
  assert.equal(person.preferred_name, 'Syn');
  assert.equal(person.pronouns, null);
  assert.equal(person.agreed_to_membership_agreement, 1);
  assert.equal(person.has_been_cseed_officer, 0);
  assert.equal(db.prepare('SELECT email FROM Member_identities').get().email, 'new@uw.edu');
  const saved = JSON.parse(
    db.prepare('SELECT payload_json FROM Membership_submissions').get().payload_json,
  );
  assert.equal(saved.more, 'hi');
  assert.equal(saved.turnstile_token, undefined);
});

test('confirming stores the same person as signing up with the check off', async (t) => {
  const { db, env, submit, confirm, emails } = setupEmailCheck(t);
  const answers = { pronouns: 'they/them', campus: 'UW Seattle', demographics: 'x', more: 'y' };
  env.EMAIL_CHECK_ENABLED = 'false';
  await submit({ ...answers, uw_email: 'before@uw.edu' });
  env.EMAIL_CHECK_ENABLED = 'true';
  await submit({ ...answers, uw_email: 'after@uw.edu' });
  await confirm(tokenIn(emails[0]));
  const [before, after] = db
    .prepare('SELECT * FROM People ORDER BY uw_email DESC')
    .all()
    .map(({ person_id, join_date, uw_email, ...rest }) => rest);
  assert.deepEqual(after, before);
});

test('known, unknown, capped and failing addresses get byte-identical replies', async (t) => {
  const { submit, confirm, emails, resend, members } = setupEmailCheck(t);
  await submit({ uw_email: 'member@uw.edu' });
  await confirm(tokenIn(emails[0]));
  const before = members();

  const unknown = await snapshot(await submit({ uw_email: 'stranger@uw.edu' }));
  assert.equal(await snapshot(await submit({ uw_email: 'MEMBER+x@uw.edu' })), unknown);
  assert.equal(emails[2].subject, '[cseed] Membership already active');
  assert.deepEqual(emails[2].to, ['member@uw.edu']);
  // The only link is the events calendar: a member's email carries no token.
  assert.deepEqual(emails[2].text.match(/https?:\S+/g), ['https://luma.com/uwcseed']);
  assert.deepEqual(emails[2].html.match(/https?:[^"<\s]+/g), ['https://luma.com/uwcseed']);

  for (const reply of [
    () => new Response('synthetic private reply', { status: 500 }),
    () => Response.json({ name: 'daily_quota_exceeded' }, { status: 429 }),
    () => Response.json({ name: 'validation_error' }, { status: 403 }),
    () => {
      throw new DOMException('timed out', 'TimeoutError');
    },
  ]) {
    resend.reply = reply;
    for (const uw_email of ['member@uw.edu', 'stranger@uw.edu'])
      assert.equal(await snapshot(await submit({ uw_email })), unknown);
  }
  // Past the cap too.
  for (let i = 0; i < 4; i++)
    for (const uw_email of ['member@uw.edu', 'stranger@uw.edu'])
      assert.equal(await snapshot(await submit({ uw_email })), unknown);
  assert.deepEqual(members(), before);
});

test('the reply never waits for Resend, for members or strangers', async (t) => {
  const { submit, confirm, emails, resend, post, settle } = setupEmailCheck(t);
  await submit({ uw_email: 'member@uw.edu' });
  await confirm(tokenIn(emails[0]));
  let release;
  const held = new Promise((resolve) => (release = resolve));
  resend.reply = async () => (await held, Response.json({ id: 'late' }));
  for (const uw_email of ['member@uw.edu', 'stranger@uw.edu'])
    assert.equal((await post('/api/membership', { ...payload(), uw_email })).status, 202);
  release();
  await settle();
});

test('members and strangers run the same database statements before the reply', async (t) => {
  const { env, submit, confirm, emails } = setupEmailCheck(t);
  await submit({ uw_email: 'member@uw.edu' });
  await confirm(tokenIn(emails[0]));
  const { prepare } = env.DB;
  const trace = async (uw_email) => {
    const seen = [];
    env.DB.prepare = (sql) => (seen.push(sql), prepare(sql));
    await submit({ uw_email });
    return seen;
  };
  assert.deepEqual(await trace('member@uw.edu'), await trace('stranger@uw.edu'));
});

test('wrong, expired, replaced and reused links get one identical reply and add nobody', async (t) => {
  const { db, submit, confirm, post, emails, members } = setupEmailCheck(t);
  const wrong = await snapshot(await confirm('A'.repeat(43)));
  assert.match(wrong, /^\[400,/);

  await submit({ first_name: 'Older' });
  await submit({ first_name: 'Newer' });
  assert.equal(await snapshot(await confirm(tokenIn(emails[0]))), wrong, 'replaced');
  assert.equal((await confirm(tokenIn(emails[1]))).status, 201);
  assert.equal(db.prepare('SELECT first_name FROM People').get().first_name, 'Newer');
  assert.equal(await snapshot(await confirm(tokenIn(emails[1]))), wrong, 'reused');

  await submit({ uw_email: 'late@uw.edu' });
  db.prepare('UPDATE Pending_signups SET expires_at = ?').run(new Date().toISOString());
  assert.equal(await snapshot(await confirm(tokenIn(emails[2]))), wrong, 'expired');

  for (const token of [undefined, null, '', 7, {}, ['x'], "' OR 1=1 --", 'A'.repeat(5000)])
    assert.equal(await snapshot(await confirm(token)), wrong, JSON.stringify(token));
  for (const body of ['null', '[]', '"text"'])
    assert.equal(await snapshot(await post('/api/membership/confirm', body)), wrong, body);
  // The stored hash is not itself a working token.
  const { token_hash } = db.prepare('SELECT token_hash FROM Pending_signups').get();
  assert.equal(await snapshot(await confirm(token_hash)), wrong);
  assert.deepEqual(members(), [1, 1, 1]);
});

test('simultaneous confirms create one member', async (t) => {
  const { submit, confirm, emails, members } = setupEmailCheck(t);
  await submit();
  const token = tokenIn(emails[0]);
  const responses = await Promise.all([1, 2, 3, 4].map(() => confirm(token)));
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 400, 400, 400]);
  const replies = await Promise.all(responses.map((r) => r.json()));
  assert.equal(replies.filter((reply) => 'name' in reply).length, 1, 'the name is sent once');
  assert.deepEqual(members(), [1, 1, 1]);
});

test('an address claimed after the email went out adds nobody', async (t) => {
  const { db, submit, confirm, emails, count, members } = setupEmailCheck(t);
  await submit({ uw_email: 'race@uw.edu' });
  db.exec(
    "INSERT INTO People (person_id, first_name, last_name, join_date) VALUES ('rival', 'R', 'V', '2026-01-01')",
  );
  db.exec("INSERT INTO Member_identities (email, person_id) VALUES ('race@uw.edu', 'rival')");
  const response = await confirm(tokenIn(emails[0]));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { ok: true, name: null }, 'no name was added');
  assert.deepEqual(members(), [1, 0, 1]);
  assert.equal(count('Pending_signups'), 0);
});

test('a failed confirm rolls back everything and the link still works afterwards', async (t) => {
  const { db, submit, confirm, emails, count, members } = setupEmailCheck(t);
  await submit();
  db.exec(
    "CREATE TRIGGER broken BEFORE INSERT ON Member_identities BEGIN SELECT RAISE(ABORT, 'private detail'); END",
  );
  const failed = await confirm(tokenIn(emails[0]));
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), RETRY_LATER);
  assert.deepEqual(members(), [0, 0, 0]);
  assert.equal(count('Pending_signups'), 1);
  db.exec('DROP TRIGGER broken');
  assert.equal((await confirm(tokenIn(emails[0]))).status, 201);
});

test('an address gets three emails a day, member or not, and keeps its last link', async (t) => {
  const { db, submit, confirm, emails, members } = setupEmailCheck(t);
  // Case and +tags are one mailbox, so they share one allowance.
  for (const uw_email of ['cap@uw.edu', 'CAP@uw.edu', 'cap+1@uw.edu', 'cap+2@uw.edu', 'cap@uw.edu'])
    assert.equal((await submit({ uw_email })).status, 202);
  assert.equal(emails.length, 3);
  assert.equal((await confirm(tokenIn(emails[2]))).status, 201);
  // Joining doesn't reset the count.
  await submit({ uw_email: 'cap@uw.edu' });
  assert.equal(emails.length, 3);
  // Another address is unaffected, and a day later this one can be emailed again.
  await submit({ uw_email: 'other@uw.edu' });
  assert.equal(emails.length, 4);
  db.prepare('UPDATE Signup_emails SET sent_at = ?').run(
    new Date(Date.now() - 25 * HOUR).toISOString(),
  );
  for (let i = 0; i < 5; i++) await submit({ uw_email: 'cap@uw.edu' });
  assert.equal(emails.length, 7);
  assert.deepEqual(members(), [1, 1, 1]);
});

test('parallel requests cannot pass the cap together', async (t) => {
  const { submit, emails, count } = setupEmailCheck(t);
  await Promise.all(Array.from({ length: 12 }, () => submit()));
  assert.equal(emails.length, 3);
  assert.equal(count('Pending_signups'), 1);
});

test('a retry with the same submission ID does not send twice in quick succession', async (t) => {
  const { db, submit, confirm, emails } = setupEmailCheck(t);
  const { submission_id } = payload();
  const first = await snapshot(await submit({ submission_id }));
  assert.equal(await snapshot(await submit({ submission_id })), first);
  await Promise.all([submit({ submission_id }), submit({ submission_id })]);
  assert.equal(emails.length, 1);
  // The first link survived the retries.
  db.prepare('UPDATE Signup_emails SET sent_at = ?').run(new Date(Date.now() - HOUR).toISOString());
  await submit({ submission_id });
  assert.equal(emails.length, 2, 'later, the same request may send again');
  assert.equal((await confirm(tokenIn(emails[1]))).status, 201);
});

test('emails Resend refused do not use up the cap; uncertain ones do', async (t) => {
  const { submit, confirm, emails, resend, count } = setupEmailCheck(t);
  const works = resend.reply;
  resend.reply = () => new Response(null, { status: 429 });
  const { submission_id } = payload();
  for (let i = 0; i < 5; i++) await submit({ submission_id });
  assert.equal(emails.length, 5);
  assert.equal(count('Signup_emails'), 0);
  resend.reply = works;
  await submit({ submission_id });
  assert.equal((await confirm(tokenIn(emails[5]))).status, 201);

  resend.reply = () => {
    throw new DOMException('timed out', 'TimeoutError');
  };
  for (let i = 0; i < 5; i++) await submit({ uw_email: 'slow@uw.edu' });
  assert.equal(emails.length, 6 + 3);
});

test('a second, unconfirmed address is neither claimed nor revealed', async (t) => {
  const { db, submit, confirm, emails, members } = setupEmailCheck(t);
  await submit({ uw_email: null, cs_email: 'victim+a@cs.washington.edu' });
  assert.deepEqual(emails[0].to, ['victim@cs.washington.edu']);
  await confirm(tokenIn(emails[0]));

  // Naming a member's CSE address must not turn this into "you're already a member".
  await submit({ uw_email: 'nosy@uw.edu', cs_email: 'victim@cs.washington.edu' });
  assert.deepEqual(emails[1].to, ['nosy@uw.edu']);
  assert.equal(emails[1].subject, '[cseed] Membership confirmation');
  await submit({ uw_email: 'two@uw.edu', cs_email: 'free@cs.washington.edu' });
  await confirm(tokenIn(emails[2]));
  assert.deepEqual(members(), [2, 2, 2]);
  assert.deepEqual(
    db
      .prepare('SELECT email FROM Member_identities ORDER BY email')
      .all()
      .map((row) => row.email),
    ['two@uw.edu', 'victim@cs.washington.edu'],
  );
  const second = db.prepare("SELECT * FROM People WHERE uw_email = 'two@uw.edu'").get();
  assert.equal(second.cs_email, null);
  // Its owner can still join with it.
  await submit({ uw_email: null, cs_email: 'free@cs.washington.edu' });
  assert.equal((await confirm(tokenIn(emails[3]))).status, 201);
  assert.deepEqual(members(), [3, 3, 3]);
});

test("reusing a member's submission ID cannot attach another address to them", async (t) => {
  const { db, submit, confirm, emails, members } = setupEmailCheck(t);
  const { submission_id } = payload();
  await submit({ submission_id, uw_email: 'one@uw.edu' });
  await confirm(tokenIn(emails[0]));
  await submit({ submission_id, uw_email: 'two@uw.edu' });
  assert.equal((await confirm(tokenIn(emails[1]))).status, 201);
  assert.deepEqual(members(), [2, 2, 2]);
  assert.equal(
    db.prepare('SELECT count(DISTINCT person_id) AS n FROM Member_identities').get().n,
    2,
  );
});

test('the confirm route keeps the origin, transport, size and rate limit rules', async (t) => {
  const { env, post, submit, confirm, emails, members } = setupEmailCheck(t);
  await submit();
  const token = tokenIn(emails[0]);
  const path = '/api/membership/confirm';
  for (const Origin of ['https://attacker.example', 'null', ''])
    assert.equal((await confirm(token, { Origin })).status, 403, Origin);
  assert.equal((await confirm(token, { 'CF-Connecting-IP': '' })).status, 403);
  assert.equal((await confirm(token, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await post(path, '{broken')).status, 400);
  assert.equal((await post(path, { token, pad: 'x'.repeat(16384) })).status, 413);
  for (const method of ['GET', 'HEAD', 'PUT', 'DELETE']) {
    const request = new Request(`https://api.example${path}`, {
      method,
      headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1' },
    });
    assert.equal((await worker.fetch(request, env)).status, 405, method);
  }
  for (const other of [`${path}/`, `${path}/x`, '/api/membership/', '/API/membership/confirm'])
    assert.equal((await post(other, { token })).status, 404, other);

  // Its own allowance: confirming never eats into sign-ups from the same campus address.
  const keys = [];
  env.SUBMISSION_LIMITER.limit = async ({ key }) => (keys.push(key), { success: true });
  env.TOTAL_LIMITER.limit = async ({ key }) => (keys.push(key), { success: true });
  await confirm('A'.repeat(43));
  assert.deepEqual(keys, ['confirm:192.0.2.1', 'confirm']);
  for (const limiter of ['SUBMISSION_LIMITER', 'TOTAL_LIMITER']) {
    const { limit } = env[limiter];
    env[limiter].limit = async () => ({ success: false });
    const limited = await confirm(token);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('Retry-After'), '60');
    env[limiter].limit = limit;
  }
  env.SUBMISSIONS_ENABLED = 'false';
  assert.equal((await confirm(token)).status, 503);
  env.SUBMISSIONS_ENABLED = 'true';
  assert.deepEqual(members(), [0, 0, 0]);
  assert.equal((await confirm(token)).status, 201);
});

test('bot checks, validation and limits still come before any email', async (t) => {
  const { env, submit, emails, count } = setupEmailCheck(t);
  assert.equal((await submit({ first_name: '' })).status, 400);
  assert.equal((await submit({ uw_email: 'x@example.com' })).status, 400);
  assert.equal((await submit({ website: 'https://spam.example' })).status, 400);
  assert.equal((await submit({ turnstile_token: '' })).status, 403);
  env.SUBMISSION_LIMITER.limit = async () => ({ success: false });
  assert.equal((await submit()).status, 429);
  assert.equal(count('Pending_signups') + count('Signup_emails') + emails.length, 0);
});

test('emails carry nothing submitted but the name, no tracking and no remote content', async (t) => {
  const { submit, emails } = setupEmailCheck(t);
  await submit({ first_name: 'Mallory', preferred_name: 'evil.example', why: 'click me' });
  const [{ options, ...email }] = emails;
  assert.equal(options.method, 'POST');
  assert.equal(options.redirect, 'manual');
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.headers.Authorization, 'Bearer synthetic-resend-key');
  assert.ok(options.headers['User-Agent'], 'Resend rejects requests without one');
  assert.deepEqual(Object.keys(email).sort(), ['from', 'html', 'subject', 'text', 'to']);
  assert.equal(email.from, 'cseed <membership@mail.example>');
  const { subject, text, html } = email;
  assert.equal(subject, '[cseed] Membership confirmation');
  assert.doesNotMatch(subject + text + html, /Mallory|evil|click me|synthetic-test/);
  assert.doesNotMatch(html, /<img|<script|<style|url\(|src=/i);
  const link = `https://cseed.co/join/confirm/#${tokenIn(email)}`;
  assert.deepEqual(text.match(/https?:\S+/g), [link]);
  assert.deepEqual(html.match(/href="[^"]*"/g), [`href="${link}"`]);
  assert.match(text, /24 hours/);
  assert.match(text, /Didn't sign up\? No worries, you can ignore/);
});

test('a new person is greeted by preferred name, else first name, only in the greeting', async (t) => {
  const { submit, emails } = setupEmailCheck(t);
  await submit({ first_name: 'Firsty', preferred_name: "O'Preferred" });
  await submit({ first_name: 'Firsty', preferred_name: null });
  assert.match(emails[0].text, /\n\nHey O'Preferred,\n\n/);
  assert.match(emails[0].html, />Hey O&#39;Preferred,</);
  assert.doesNotMatch(emails[0].text + emails[0].html, /Firsty/);
  assert.match(emails[1].text, /\n\nHey Firsty,\n\n/);
  for (const { subject, text, html, from, to, options } of emails) {
    assert.equal(subject, '[cseed] Membership confirmation');
    for (const body of [text, html]) assert.equal(body.match(/Preferred|Firsty/g).length, 1);
    assert.doesNotMatch(JSON.stringify([from, to, options.headers]), /Preferred|Firsty/);
  }
});

test('a member is greeted by their own record, never by the submitted name', async (t) => {
  const { db, submit, confirm, emails } = setupEmailCheck(t);
  await submit({ first_name: 'Stored', preferred_name: 'Chosen' });
  await confirm(tokenIn(emails[0]));
  const again = async () => {
    db.exec('DELETE FROM Signup_emails');
    await submit({ first_name: 'Nasty', preferred_name: 'Nastier' });
    const { subject, text, html } = emails.at(-1);
    assert.equal(subject, '[cseed] Membership already active');
    assert.doesNotMatch(text + html, /Nast/);
    return /^Hey .*$/m.exec(text)[0];
  };
  assert.equal(await again(), 'Hey Chosen,');
  db.exec('UPDATE People SET preferred_name = NULL');
  assert.equal(await again(), 'Hey Stored,');
  db.exec("UPDATE People SET first_name = 'evil.example'");
  assert.equal(await again(), 'Hey there,');
});

test('only plain names are used in the greeting', () => {
  const hey = (preferred_name) => greeting({ preferred_name, first_name: '' });
  for (const name of [
    ...['José', 'Nguyễn', "O'Brien", 'O’Brien', 'Anne-Marie', 'Mary Jane', '小明', 'अनिता'],
    'a'.repeat(30),
  ])
    assert.equal(hey(name), `Hey ${name},`);
  assert.equal(hey('  Jose\u0301 '), 'Hey José,');
  for (const name of [
    ...['https://evil.example', 'a.com', 'a@b', 'J.', 'Ann3', '٣', 'a'.repeat(31), 'Ann\nBob'],
    ...['Ann\r\nBob', '<b>Ann</b>', 'Ann&Bob', 'Ann  Bob', 'Ann\u00a0Bob', 'Ann 🎉', "-'", ''],
    // Bidi override, zero-width space and joiner, Hangul filler, variation selector, lone mark.
    ...['Ann\u202eBob', 'Ann\u200bBob', 'Ann\u200dBob', '\u3164', 'Ann\ufe0f', '\u0301Ann'],
  ])
    assert.equal(hey(name), 'Hey there,', JSON.stringify(name));
  assert.equal(greeting({ preferred_name: 'a.com', first_name: 'Ann' }), 'Hey there,');
  assert.equal(greeting({ preferred_name: null, first_name: null }), 'Hey there,');
});

// Invented words, so the tests don't depend on what the list holds.
function block(t, ...words) {
  for (const word of words) blockedNames.add(word);
  t.after(() => words.forEach((word) => blockedNames.delete(word)));
}

test('a blocked word is matched whole, whatever its case, accents or separators', (t) => {
  block(t, 'zorbla');
  const hey = (first_name) => greeting({ first_name });
  for (const name of [
    ...['zorbla', 'ZORBLA', 'Zórblä', 'Ann Zorbla', 'Zorbla-Ann', "O'Zorbla", 'O’Zorbla'],
    ...['z-o-r-b-l-a', 'Zor bla', "zor'bla"],
  ])
    assert.equal(hey(name), 'Hey there,', name);
  for (const name of ['Zorblason', 'Mazorbla', 'Zorbl', 'Ann Zorblason'])
    assert.equal(hey(name), `Hey ${name},`);
});

test('a blocked name still signs up, is never logged, and stored names are checked too', async (t) => {
  const { submit, confirm, emails, logs, members } = setupEmailCheck(t);
  block(t, 'zorbla');
  assert.equal((await submit({ first_name: 'Zorbla', preferred_name: null })).status, 202);
  assert.equal((await confirm(tokenIn(emails[0]))).status, 201);
  assert.deepEqual(members(), [1, 1, 1]);
  await submit({ first_name: 'Ann', preferred_name: null });
  assert.equal(emails[1].subject, '[cseed] Membership already active');
  for (const { text, html } of emails) {
    assert.match(text, /^Hey there,$/m);
    assert.doesNotMatch(text + html, /zorbla/i);
  }
  assert.doesNotMatch(logs.join('\n'), /zorbla/i);
});

const exportedNames = async (env) => {
  env.MEMBER_NAMES_EXPORT_TOKEN = 'synthetic-export-secret';
  const response = await worker.fetch(
    new Request('https://api.example/internal/member-names', {
      headers: { Authorization: 'Bearer synthetic-export-secret' },
    }),
    env,
  );
  assert.equal(response.status, 200);
  return (await response.json()).names;
};

test('the name returned on confirming is exactly the one the wall export will hold', async (t) => {
  const { env, submit, confirm, emails } = setupEmailCheck(t);
  const returned = [];
  for (const [i, fields] of [
    { first_name: 'Zoe', last_name: 'Sample', preferred_name: '  Amy   Lou ' },
    { first_name: 'Ben', last_name: "O'Example-Test", preferred_name: '' },
    { first_name: 'Cy', last_name: 'Test', preferred_name: null },
    { first_name: 'E\u0301lodie', last_name: 'Mu\u0308ster', preferred_name: '   ' },
    { first_name: '\u674e', last_name: '\u793a\u4f8b' },
  ].entries()) {
    await submit({ uw_email: `synthetic-${i}@uw.edu`, ...fields });
    returned.push((await (await confirm(tokenIn(emails[i]))).json()).name);
  }
  assert.deepEqual(returned, [
    'Amy Lou Sample',
    "Ben O'Example-Test",
    'Cy Test',
    '\u00c9lodie M\u00fcster',
    '\u674e \u793a\u4f8b',
  ]);
  assert.deepEqual((await exportedNames(env)).sort(), returned.sort());
});

test('a blocked name stays off the wall and out of the confirm reply, but is a member', async (t) => {
  const { env, submit, confirm, emails, members } = setupEmailCheck(t);
  block(t, 'zorbla');
  const names = [
    [{ first_name: 'Zorbla', last_name: 'Test' }, null],
    [{ first_name: 'Ann', last_name: 'Zórbla' }, null],
    [{ first_name: 'Ann', last_name: 'Example', preferred_name: 'z-o-r-b-l-a' }, null],
    [{ first_name: 'Ann', last_name: 'z.o.r.b.l.a' }, null],
    [{ first_name: 'Zor', last_name: 'Bla' }, null],
    [{ first_name: 'Ann', last_name: 'Zorbla7' }, null],
    [{ first_name: 'Ann', last_name: 'Zorblason' }, 'Ann Zorblason'],
    // Only the name that would be shown counts.
    [{ first_name: 'Zorbla', last_name: 'Test', preferred_name: 'Bea' }, 'Bea Test'],
  ];
  for (const [i, [fields, name]] of names.entries()) {
    await submit({ uw_email: `synthetic-${i}@uw.edu`, ...fields });
    const response = await confirm(tokenIn(emails[i]));
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { ok: true, name }, JSON.stringify(fields));
  }
  assert.deepEqual(await exportedNames(env), ['Ann Zorblason', 'Bea Test']);
  assert.deepEqual(members(), [8, 8, 8]);
});

test('the blocked names list ignores blank lines and comments', () => {
  const list = '\n# note\n\n  Zórbla \r\nplimf\n';
  assert.deepEqual(
    parseBlockedNames(list).map(({ word, line }) => [word, line]),
    [
      ['zorbla', 3],
      ['plimf', 4],
    ],
  );
});

test('every line of backend/blocked-names.js is usable', () => {
  const source = readFileSync(new URL('../blocked-names.js', import.meta.url), 'utf8');
  const firstLine = source.slice(0, source.indexOf('`')).split('\n').length;
  const seen = new Map();
  for (const { text, word, line } of parseBlockedNames(blockedList)) {
    const at = `backend/blocked-names.js line ${firstLine + line}`;
    assert.match(text, /^(\p{L}\p{M}*)+$/u, `${at}: use one word per line, letters only`);
    assert.ok(!seen.has(word), `${at}: already on line ${seen.get(word)}`);
    seen.set(word, firstLine + line);
  }
});

test('logs and replies never contain tokens, addresses, answers or Resend replies', async (t) => {
  const { db, submit, confirm, emails, resend, logs } = setupEmailCheck(t);
  const replies = [];
  const read = async (response) => replies.push(await (await response).text());
  for (const reply of [
    resend.reply,
    () => new Response('synthetic-private-reply', { status: 500 }),
    () => new Response('synthetic-private-reply', { status: 422 }),
    () => new Response('synthetic-private-reply', { status: 429 }),
    () => {
      throw new Error('synthetic-private-reply secret@uw.edu');
    },
  ]) {
    resend.reply = reply;
    await read(submit({ uw_email: 'secret@uw.edu', first_name: 'Hushhush' }));
  }
  await read(confirm('B'.repeat(43)));
  // The one reply that carries a name: the token's holder gets their own back.
  assert.deepEqual(await (await confirm(tokenIn(emails.at(-1)))).json(), {
    ok: true,
    name: 'Hushhush Test',
  });
  db.exec('DROP TABLE Signup_emails; DROP TABLE Pending_signups');
  await read(submit({ uw_email: 'secret@uw.edu', first_name: 'Hushhush' }));
  await read(confirm(tokenIn(emails[0])));
  await worker.scheduled({ scheduledTime: Date.parse('2026-09-28T20:00:00Z') }, {});
  assert.ok(logs.length >= 7);
  const output = [...logs, ...replies].join('\n');
  assert.doesNotMatch(output, /secret|Hushhush|synthetic|private|B{43}|SQL|no such table/i);
  for (const email of emails) assert.ok(!output.includes(tokenIn(email)));
});

test('the cron deletes expired rows at every run, whatever happens to the wall rebuild', async (t) => {
  const { db, env, submit, count, emails } = setupEmailCheck(t);
  const age = (hours) => {
    const at = (offset) => new Date(Date.now() + offset * HOUR).toISOString();
    db.prepare('UPDATE Pending_signups SET created_at = ?, expires_at = ?').run(
      at(-hours),
      at(24 - hours),
    );
    db.prepare('UPDATE Signup_emails SET sent_at = ?').run(at(-hours));
  };
  const run = (time) => worker.scheduled({ scheduledTime: Date.parse(time) }, env);
  const rows = () => [count('Pending_signups'), count('Signup_emails')];

  await submit({ uw_email: 'old@uw.edu' });
  age(25);
  await submit({ uw_email: 'fresh@uw.edu' });
  await run('2026-09-28T15:00:00Z'); // 8 a.m. Pacific: no rebuild
  assert.deepEqual(rows(), [1, 1]);
  assert.equal(db.prepare('SELECT email FROM Pending_signups').get().email, 'fresh@uw.edu');

  age(25);
  env.EMAIL_CHECK_ENABLED = 'false'; // leftovers go even after the switch is turned off
  await assert.rejects(run('2026-09-28T14:00:00Z'), /configure SITE_DEPLOY_HOOK_URL/);
  assert.deepEqual(rows(), [0, 0]);
  assert.equal(emails.length, 2);

  // And a failed cleanup doesn't stop the rebuild.
  env.DB.batch = async () => {
    throw new Error('private detail');
  };
  await assert.rejects(run('2026-09-28T14:00:00Z'), /configure SITE_DEPLOY_HOOK_URL/);
});

test('migration 0005 leaves a database with members exactly as it was', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrate = (name) =>
    db.exec(readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  migrate('0001_membership.sql');
  migrate('0002_member_wall.sql');
  db.exec(`INSERT INTO People (person_id, first_name, last_name, join_date, uw_email) VALUES
    ('a', 'Ada', 'Early', '2026-09-01', 'ada@uw.edu'), ('b', 'Bo', 'Later', '2026-09-02', 'ada+x@uw.edu')`);
  migrate('0003_member_identities.sql');
  migrate('0004_notion_webhook_setup.sql');
  const dump = () => {
    const tables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE '%ending_signups%'")
      .all()
      .filter(({ name }) => !/signup_emails/i.test(name));
    return JSON.stringify([
      tables,
      ['People', 'Member_identities', 'Membership_submissions', 'Member_wall_sync'].map((table) =>
        db.prepare(`SELECT * FROM ${table}`).all(),
      ),
    ]);
  };
  const before = dump();
  migrate('0005_pending_signups.sql');
  assert.equal(dump(), before);
});

test('sprout click counter counts clicks and answers only listed origins', async (t) => {
  const { env } = setup(t);
  const call = (method, headers = {}) =>
    worker.fetch(new Request('https://api.example/api/sprout-clicks', { method, headers }), env, {
      waitUntil() {},
    });
  assert.deepEqual(await (await call('GET')).json(), { count: 0 });
  assert.equal((await call('POST')).status, 403); // a POST needs a listed Origin
  assert.equal((await call('POST', { Origin: 'https://evil.example' })).status, 403);
  const first = await call('POST', { Origin: origin });
  assert.equal(first.headers.get('Access-Control-Allow-Origin'), origin);
  assert.deepEqual(await first.json(), { count: 1 });
  assert.deepEqual(await (await call('POST', { Origin: origin })).json(), { count: 2 });
  assert.deepEqual(await (await call('GET')).json(), { count: 2 });
  env.CLICK_LIMITER = { limit: async () => ({ success: false }) };
  assert.deepEqual(
    await (await call('POST', { Origin: origin, 'CF-Connecting-IP': '192.0.2.1' })).json(),
    { count: 2 },
  );
});
