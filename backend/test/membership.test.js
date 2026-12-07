import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { validateMembership } from '../src/appropriateness.js';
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
            db.prepare(sql).run(...args);
            return { success: true };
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
