import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';

const TOKEN = 'secret_syntheticVerificationToken0123456789';
const DATA_SOURCE = '11111111-2222-3333-4444-555555555555';
const PAGE = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const HOOK = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic-hook';

const event = (type, changes = {}) => ({
  id: 'synthetic-event',
  type,
  entity: { id: PAGE, type: 'page' },
  data: { parent: { id: 'synthetic', type: 'database', data_source_id: DATA_SOURCE } },
  ...changes,
});
const sign = (body, token = TOKEN) =>
  `sha256=${createHmac('sha256', token).update(body).digest('hex')}`;

function setup(t, { status = 'Published', page = {}, notionStatus = 200, hookStatus = 200 } = {}) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(
    readFileSync(new URL('../migrations/0004_notion_webhook_setup.sql', import.meta.url), 'utf8'),
  );
  const logs = [];
  for (const level of ['info', 'error']) {
    t.mock.method(console, level, (...args) => logs.push(args.join(' ')));
  }
  const calls = { builds: 0, lookups: 0 };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === HOOK) {
      calls.builds++;
      return hookStatus === 200
        ? Response.json({ success: true, result: { build_uuid: 'synthetic-build' } })
        : new Response('private response', { status: hookStatus });
    }
    calls.lookups++;
    assert.equal(
      url,
      `https://api.notion.com/v1/pages/${PAGE.replaceAll('-', '')}?filter_properties=Status`,
    );
    assert.equal(options.headers.Authorization, 'Bearer synthetic-notion-token');
    if (notionStatus !== 200) return new Response('private response', { status: notionStatus });
    return Response.json({
      parent: { type: 'data_source_id', data_source_id: DATA_SOURCE },
      in_trash: false,
      properties: { Status: { id: 'XGe%40', type: 'status', status: { name: status } } },
      ...page,
    });
  });
  const env = {
    NOTION_WEBHOOK_TOKEN: TOKEN,
    NOTION_TOKEN: 'synthetic-notion-token',
    // Notion URLs show ids without dashes, so both spellings must match.
    NOTION_JOURNAL_DATA_SOURCE_ID: DATA_SOURCE.replaceAll('-', ''),
    SITE_DEPLOY_HOOK_URL: HOOK,
    TOTAL_LIMITER: { limit: async () => ({ success: true }) },
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({ run: async () => db.prepare(sql).run(...args) }),
      }),
    },
  };
  const send = async (payload, { signature, method = 'POST' } = {}) => {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const response = await worker.fetch(
      new Request('https://api.example/internal/notion-webhook', {
        method,
        body: method === 'POST' ? body : undefined,
        headers: signature === null ? {} : { 'X-Notion-Signature': signature ?? sign(body) },
      }),
      env,
    );
    return { status: response.status, body: await response.json() };
  };
  const stored = () => db.prepare('SELECT * FROM Notion_webhook_setup').all();
  return { env, send, calls, logs, stored };
}

const edited = (...ids) => {
  const payload = event('page.properties_updated');
  payload.data.updated_properties = ids;
  return payload;
};

test('publishing, editing, unpublishing and deleting each start one build', async (t) => {
  for (const [name, payload, options] of [
    ['publish', edited('XGe%40'), {}],
    ['edit a property of a published entry', edited('title'), {}],
    ['unpublish', edited('title', 'XGe%40'), { status: 'Draft' }],
    ['unpublish, id encoded differently', edited('XGe@'), { status: 'Draft' }],
    ['delete a published entry', event('page.deleted'), { page: { in_trash: true } }],
    ['restore a published entry', event('page.undeleted'), {}],
    ['move an entry away', edited('title'), { page: { parent: { data_source_id: PAGE } } }],
    ['delete for good', event('page.deleted'), { notionStatus: 404 }],
    ['no list of changes', event('page.properties_updated'), { status: 'Draft' }],
  ]) {
    await t.test(name, async (t) => {
      const { send, calls } = setup(t, options);
      assert.deepEqual(await send(payload), { status: 200, body: { ok: true, rebuild: true } });
      assert.deepEqual(calls, { builds: 1, lookups: 1 });
    });
  }
});

test('changes to drafts start no build', async (t) => {
  for (const status of ['Draft', 'In review']) {
    for (const payload of [
      edited('title', 'bDf%5B'),
      edited('%E0%A4%A'),
      event('page.content_updated'),
      event('page.deleted'),
      event('page.undeleted'),
    ]) {
      const { send, calls } = setup(t, { status });
      assert.deepEqual(await send(payload), { status: 200, body: { ok: true, rebuild: false } });
      assert.equal(calls.builds, 0);
      t.mock.restoreAll();
    }
  }
});

test('content edits rebuild only for published entries', async (t) => {
  await t.test('published', async (t) => {
    const { send, calls } = setup(t);
    assert.equal((await send(event('page.content_updated'))).body.rebuild, true);
    assert.deepEqual(calls, { builds: 1, lookups: 1 });
  });
  for (const status of ['Draft', 'In review']) {
    await t.test(status, async (t) => {
      const { send, calls } = setup(t, { status });
      assert.deepEqual(await send(event('page.content_updated')), {
        status: 200,
        body: { ok: true, rebuild: false },
      });
      assert.deepEqual(calls, { builds: 0, lookups: 1 });
    });
  }
  for (const [name, options] of [
    ['moved to another data source', { page: { parent: { data_source_id: PAGE } } }],
    ['no longer shared', { notionStatus: 404 }],
  ]) {
    await t.test(name, async (t) => {
      const { send, calls } = setup(t, options);
      assert.equal((await send(event('page.content_updated'))).body.rebuild, false);
      assert.equal(calls.builds, 0);
    });
  }
});

test('missing, malformed and wrong signatures are rejected', async (t) => {
  const { send, calls, stored } = setup(t);
  const body = JSON.stringify(event('page.deleted'));
  for (const signature of [
    null,
    '',
    'sha256=',
    'sha256=zz',
    sign(body).slice(0, -1),
    sign(body).slice('sha256='.length),
    sign(body, 'another-token'),
    sign(`${body} `),
  ]) {
    assert.equal((await send(body, { signature })).status, 401, String(signature));
  }
  // Once the secret is set, an unsigned token request can no longer reach the database.
  assert.equal((await send({ verification_token: TOKEN }, { signature: null })).status, 401);
  assert.deepEqual(stored(), []);
  assert.deepEqual(calls, { builds: 0, lookups: 0 });
});

test('signed events from outside the journal are acknowledged and ignored', async (t) => {
  const { send, calls } = setup(t);
  for (const payload of [
    event('page.deleted', { data: { parent: { type: 'database', data_source_id: PAGE } } }),
    event('page.deleted', { data: { parent: { type: 'page', id: DATA_SOURCE } } }),
    event('page.deleted', { data: undefined }),
    event('page.deleted', { entity: { id: PAGE, type: 'block' } }),
    event('comment.created'),
    event('page.locked'),
    null,
    [],
  ]) {
    assert.deepEqual(await send(payload), { status: 200, body: { ok: true, rebuild: false } });
  }
  assert.deepEqual(calls, { builds: 0, lookups: 0 });
});

test('oversized, invalid and non-POST requests are refused', async (t) => {
  const { send, calls } = setup(t);
  assert.equal((await send('x'.repeat(256 * 1024 + 1))).status, 413);
  assert.equal((await send('{')).status, 400);
  assert.equal((await send('', { method: 'GET' })).status, 405);
  assert.deepEqual(calls, { builds: 0, lookups: 0 });
});

test('failures ask Notion to retry and never log or return private details', async (t) => {
  for (const [options, type] of [
    [{ hookStatus: 500 }, 'page.deleted'],
    [{ notionStatus: 500 }, 'page.content_updated'],
  ]) {
    await t.test(type, async (t) => {
      const { send, logs } = setup(t, options);
      assert.deepEqual(await send(event(type)), {
        status: 503,
        body: { error: 'Unavailable.' },
      });
      assert.match(logs.join('\n'), /^Journal: .*HTTP 500/);
      assert.doesNotMatch(logs.join('\n'), /private response|synthetic/);
    });
  }
  await t.test('missing configuration', async (t) => {
    const { env, send, logs, calls } = setup(t);
    delete env.NOTION_JOURNAL_DATA_SOURCE_ID;
    assert.equal((await send(event('page.deleted'))).status, 503);
    assert.match(logs.join('\n'), /configure NOTION_JOURNAL_DATA_SOURCE_ID/);
    assert.equal(calls.builds, 0);
  });
});

test('the setup token is kept for the owner only until the secret is set', async (t) => {
  const { env, send, logs, stored, calls } = setup(t);
  delete env.NOTION_WEBHOOK_TOKEN;
  const unsigned = { signature: null };
  // Nothing but a token is accepted, so an unsigned event can never rebuild.
  assert.equal((await send(event('page.deleted'), unsigned)).status, 503);
  for (const verification_token of ['short', '<script>alert(1)</script>-padding', 7, null]) {
    assert.equal((await send({ verification_token }, unsigned)).status, 503);
  }
  assert.deepEqual(stored(), []);

  assert.equal((await send({ verification_token: `${TOKEN}-old` }, unsigned)).status, 200);
  assert.equal((await send({ verification_token: TOKEN }, unsigned)).status, 200);
  assert.deepEqual(
    stored().map((row) => row.verification_token),
    [TOKEN],
  );
  assert.doesNotMatch(logs.join('\n'), new RegExp(TOKEN));

  env.TOTAL_LIMITER.limit = async () => ({ success: false });
  assert.equal((await send({ verification_token: `${TOKEN}-new` }, unsigned)).status, 429);
  assert.equal(stored()[0].verification_token, TOKEN);
  assert.equal(calls.builds, 0);
});

test('the webhook works the same whatever the sign-up email check says', async (t) => {
  for (const value of ['true', 'false', 'typo', undefined]) {
    const { env, send, calls } = setup(t);
    env.EMAIL_CHECK_ENABLED = value;
    assert.deepEqual(await send(edited('title')), {
      status: 200,
      body: { ok: true, rebuild: true },
    });
    assert.equal((await send(edited('title'), { signature: null })).status, 401);
    assert.equal(calls.builds, 1);
    t.mock.restoreAll();
  }
});
