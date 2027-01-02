// The journal from Notion to finished pages: a fake Notion server, the real site build, and the
// real webhook handler, which starts each build after the first. Takes about a minute.
//
//   npm run test:journal-site
//
// Needs Node 22.18 or newer. Builds go to node_modules/.cache/journal-site.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import worker from '../backend/src/index.js';

const root = new URL('../', import.meta.url);
const dist = new URL('node_modules/.cache/journal-site/', root);
const SOURCE = '11111111-2222-3333-4444-555555555555';
const TOKEN = 'synthetic-notion-token';
const WEBHOOK_TOKEN = 'secret_syntheticVerificationToken0123456789';
const HOOK = 'https://api.cloudflare.com/client/v4/workers/builds/deploy_hooks/synthetic-hook';
const FILES = 'https://files.example';
const SIGNED = '?X-Amz-Signature=private-signature';

// ---- The journal database ----------------------------------------------------------------

const rich = (text) => ({ type: 'rich_text', rich_text: text ? [{ plain_text: text }] : [] });
const files = (name) => ({
  type: 'files',
  files: name ? [{ type: 'file', file: { url: `${FILES}/${name}${SIGNED}` } }] : [],
});
const select = (name) => ({ type: 'select', select: name ? { name } : null });
const day = (start) => ({ type: 'date', date: start ? { start } : null });

/** An entry with every optional property empty, until `properties` says otherwise. */
function entry(number, slug, type, properties = {}, body = `Body of ${slug}.`) {
  return {
    id: `00000000-0000-0000-0000-${String(number).padStart(12, '0')}`,
    created_time: `2026-01-01T00:00:${String(number).padStart(2, '0')}.000Z`,
    in_trash: false,
    parent: { type: 'data_source_id', data_source_id: SOURCE },
    body,
    properties: {
      Title: { type: 'title', title: [{ plain_text: `Title of ${slug}` }] },
      Slug: rich(slug),
      Status: { id: 'st%40t', ...select('Published') },
      Type: select(type),
      'Published date': day(`2026-11-${String(number).padStart(2, '0')}`),
      Topics: { type: 'multi_select', multi_select: [] },
      Summary: rich(),
      Author: rich(),
      'Author role': rich(),
      'Author photo': files(),
      Cover: files(),
      Featured: { type: 'checkbox', checkbox: false },
      Speaker: rich(),
      Event: rich(),
      'Event date': day(),
      Quote: rich(),
      'Signed by': rich(),
      ...properties,
    },
  };
}
const everything = {
  Topics: { type: 'multi_select', multi_select: [{ name: 'Design' }] },
  Summary: rich('A summary for the list.'),
  Author: rich('Guest Writer'),
  'Author role': rich('visiting engineer'),
  'Author photo': files('face.png'),
  Cover: files('cover.png'),
  Speaker: rich('Ada Speaker'),
  Event: rich('demo night'),
  'Event date': day('2026-10-30'),
  Quote: rich('Start before you are ready.'),
  'Signed by': rich('The 2026 officers'),
};
const pair = `<columns>
<column>
![First photo](${FILES}/one.png${SIGNED})
</column>
<column>
![Second photo](${FILES}/two.png${SIGNED})
</column>
</columns>`;
const pages = [
  entry(1, 'bare-opinion', 'Opinion'),
  entry(2, 'full-opinion', 'Opinion', everything, `Hello <script>alert(1)</script>\n\n${pair}`),
  entry(3, 'bare-talk', 'Talk notes'),
  entry(4, 'full-talk', 'Talk notes', everything),
  entry(5, 'bare-statement', 'Statement'),
  entry(6, 'full-statement', 'Statement', everything),
  entry(7, 'broken-cover', 'Opinion', { Cover: files('missing.png') }),
  entry(8, 'Bad Slug', 'Opinion'),
  entry(9, 'unknown-type', 'Recipe'),
  entry(10, 'hidden-draft', 'Opinion', { Status: { id: 'st%40t', ...select('Draft') } }),
];
const find = (slug) => pages.find((page) => page.properties.Slug.rich_text[0].plain_text === slug);

// ---- Its server --------------------------------------------------------------------------

const requests = [];
const limited = new Set();
let origin;
const photo = await sharp({
  create: { width: 3600, height: 2400, channels: 3, background: 'teal' },
})
  .png()
  .toBuffer();

const server = createServer(async (request, response) => {
  let body = '';
  for await (const chunk of request) body += chunk;
  const { pathname } = new URL(request.url, 'http://fake');
  requests.push(`${request.method} ${pathname}`);
  const json = (value, status = 200, headers = {}) =>
    response
      .writeHead(status, { 'Content-Type': 'application/json', ...headers })
      .end(JSON.stringify(value));
  if (pathname === '/members') return json({ names: ['Test Person'] });
  if (pathname === '/missing.png') return response.writeHead(403).end('private body');
  if (pathname.endsWith('.png')) return response.writeHead(200).end(photo);
  if (request.headers.authorization !== `Bearer ${TOKEN}`) return json({}, 401);

  const page = pages.find(
    ({ id }) => pathname.split('/')[3]?.replaceAll('-', '') === id.replaceAll('-', ''),
  );
  // The first request for the list and for one entry are told to wait.
  if (/query$|0004\/markdown$/.test(pathname) && !limited.has(pathname)) {
    limited.add(pathname);
    return json({ message: 'private message' }, 429, { 'Retry-After': '1' });
  }
  if (pathname.endsWith('/query')) {
    // Two at a time, and drafts too: the site must not depend on Notion's filter.
    const start = Number(JSON.parse(body).start_cursor ?? 0);
    const more = start + 2 < pages.length;
    return json({
      results: pages.slice(start, start + 2).map(({ body: _, ...result }) => result),
      has_more: more,
      next_cursor: more ? String(start + 2) : null,
    });
  }
  if (pathname.endsWith('/markdown')) return json({ truncated: false, markdown: page.body });
  if (pathname.startsWith('/v1/data_sources/')) return json({ properties: pages[0].properties });
  if (page) return json(page);
  return json({}, 404);
});

// ---- Building the site -------------------------------------------------------------------

async function build() {
  // The build's own requests go to the fake server; nothing in the site knows about it.
  const reroute = `const real = fetch; globalThis.fetch = (input, options) => real(
    String(input).replace(/^https:\\/\\/(?:api\\.notion\\.com|files\\.example|members\\.example)/, ${JSON.stringify(origin)}), options)`;
  const child = spawn(
    process.execPath,
    [
      `--import=data:text/javascript,${encodeURIComponent(reroute)}`,
      fileURLToPath(new URL('node_modules/astro/bin/astro.mjs', root)),
      'build',
      '--outDir',
      fileURLToPath(dist),
    ],
    {
      cwd: fileURLToPath(root),
      env: {
        ...process.env,
        NOTION_TOKEN: TOKEN,
        NOTION_JOURNAL_DATA_SOURCE_ID: SOURCE,
        MEMBER_NAMES_EXPORT_URL: 'https://members.example/members',
        MEMBER_NAMES_EXPORT_TOKEN: 'synthetic',
        PUBLIC_TURNSTILE_SITE_KEY: 'synthetic',
        PUBLIC_MEMBERSHIP_API_URL: '/api/membership',
      },
    },
  );
  let log = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (log += data));
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 0, log);
  return log;
}
const has = (path) => existsSync(new URL(path, dist));
const read = (path) => readFileSync(new URL(path, dist), 'utf8');
const entryPage = (slug) => read(`journal/${slug}/index.html`);
/** What visitors and search engines can find. */
const published = () => {
  const inSitemap = [...read('sitemap.xml').matchAll(/\/journal\/([^/<]+)\/</g)].map((m) => m[1]);
  for (const slug of inSitemap) {
    assert.ok(has(`journal/${slug}/index.html`), slug);
    assert.ok(read('journal/index.html').includes(`href="/journal/${slug}/"`), slug);
    assert.ok(read('llms.txt').includes(`/journal/${slug}/`), slug);
  }
  return inSitemap;
};

before(async () => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// ---- Tests -------------------------------------------------------------------------------

test('the first build publishes every good entry and nothing else', async () => {
  const log = await build();
  assert.deepEqual(published(), [
    'broken-cover',
    'full-statement',
    'bare-statement',
    'full-talk',
    'bare-talk',
    'full-opinion',
    'bare-opinion',
  ]);
  const list = requests.filter((request) => request.endsWith('/query'));
  assert.equal(list.length, 1 + pages.length / 2, 'one retry, then every page of results');
  assert.equal(requests.filter((request) => request.includes('0004/markdown')).length, 2);
  assert.ok(!requests.some((request) => request.includes('0010/')), 'drafts are never read');
  assert.match(log, /skipped an entry with a slug that is not/);
  assert.match(log, /skipped an entry with a type that is not Opinion, Talk notes, Statement/);
  assert.match(log, /left out the cover in "broken-cover"/);

  // No draft, credential or expiring link reaches the site or the log.
  const everyPage = [...published().map(entryPage), read('journal/index.html'), read('llms.txt')];
  for (const text of [log, ...everyPage]) {
    assert.doesNotMatch(text, /hidden-draft|private-signature|files\.example|synthetic-notion/);
    assert.doesNotMatch(text, /private (?:body|message)/);
  }
});

test('each type shows its own details, and does without the ones it lacks', () => {
  /** The words in an entry's page, without its scripts, styles and "More from the journal". */
  const text = (slug) => {
    const main = /<main[\s\S]*<\/main>/.exec(entryPage(slug))[0].split('More from the journal')[0];
    return [...main.matchAll(/<(\/?\w+)[^>]*>([^<]*)/g)]
      .filter(([, tag]) => tag !== 'script' && tag !== 'style')
      .map(([, , words]) => words)
      .join(' ')
      .replace(/\s+/g, ' ');
  };
  const opinion = text('full-opinion');
  for (const part of ['Opinion , design', 'A summary for', 'Guest Writer', 'visiting engineer']) {
    assert.ok(opinion.includes(part), part);
  }
  assert.doesNotMatch(opinion, /Ada Speaker|Start before|2026 officers/);
  assert.match(opinion, /&lt;script&gt;/);
  assert.match(entryPage('full-opinion'), /<div class="journal-fade">/);

  const talk = text('full-talk');
  for (const part of ['Start before you are ready.', 'Ada Speaker, at demo night', 'Oct 30']) {
    assert.ok(talk.includes(part), part);
  }
  const statement = text('full-statement');
  assert.match(statement, /Statement from cseed .* November 6, 2026 .* The 2026 officers/);
  assert.doesNotMatch(statement, /Guest Writer|Ada Speaker|Start before/);
  assert.match(text('bare-statement'), /The cseed officer team/);

  for (const slug of ['bare-opinion', 'bare-talk', 'bare-statement', 'broken-cover']) {
    assert.match(text(slug), new RegExp(`Title of ${slug}`));
    assert.doesNotMatch(text(slug), /undefined|null|Speaker|Signed/, slug);
    assert.doesNotMatch(entryPage(slug), /class="opener-photo/, slug);
  }
  for (const slug of published()) {
    assert.equal(entryPage(slug).match(/<h1\b/g).length, 1, slug);
    assert.equal(entryPage(slug).match(/<article class="tile\b/g).length, 3, slug);
  }
});

test('images are local and resized; entries have a share image, SEO and a footer link', async () => {
  const html = entryPage('full-opinion');
  const srcset = /class="opener-photo"[^>]*srcset="([^"]+)"/.exec(html)[1];
  const widths = srcset.split(', ').map((candidate) => parseInt(candidate.split(' ')[1]));
  assert.deepEqual(widths, [640, 1280, 2000, 3200]);
  for (const candidate of srcset.split(', ')) {
    const [path, width] = candidate.split(' ');
    const info = await sharp(readFileSync(new URL(`.${path}`, dist))).metadata();
    assert.deepEqual([info.format, info.width], ['webp', parseInt(width)]);
  }
  // Link previews are cut from the cover as a 1200x630 JPEG; an entry without a cover gets
  // the community photo, under its own address.
  const share = /property="og:image" content="https:\/\/cseed\.co(\/images\/social\/[^"]+)"/.exec(
    html,
  );
  assert.equal(share?.[1], '/images/social/journal-full-opinion.jpg');
  const card = await sharp(readFileSync(new URL(`.${share[1]}`, dist))).metadata();
  assert.deepEqual([card.format, card.width, card.height], ['jpeg', 1200, 630]);
  assert.match(
    entryPage('bare-opinion'),
    /og:image" content="https:\/\/cseed\.co\/images\/social\/journal-bare-opinion\.jpg"/,
  );
  assert.ok(has('./images/social/journal-bare-opinion.jpg'), 'the fallback card exists');
  assert.match(html, /<title>cseed \| Title of full-opinion<\/title>/);
  assert.match(html, /name="description" content="A summary for the list\."/);

  const posting = (slug) =>
    JSON.parse(/ld\+json"[^>]*>([\s\S]*?)<\/script>/.exec(entryPage(slug))[1])['@graph'].find(
      (node) => node['@type'] === 'BlogPosting',
    );
  assert.deepEqual(posting('full-opinion').author, { '@type': 'Person', name: 'Guest Writer' });
  // Structured data keeps the full-size cover; only link previews use the card.
  assert.match(posting('full-opinion').image, /^https:\/\/cseed\.co\/images\/journal\/.+\.webp$/);
  assert.equal(posting('bare-opinion').author, undefined);
  assert.match(posting('full-statement').author['@id'], /organization/);
  assert.match(read('index.html'), /<a[^>]*href="\/journal\/"/);
});

test('publishing, editing and unpublishing in Notion each change the site', async (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('backend/migrations/0004_notion_webhook_setup.sql', root), 'utf8'));
  const env = {
    NOTION_TOKEN: TOKEN,
    NOTION_JOURNAL_DATA_SOURCE_ID: SOURCE,
    SITE_DEPLOY_HOOK_URL: HOOK,
    TOTAL_LIMITER: { limit: async () => ({ success: true }) },
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({ run: async () => db.prepare(sql).run(...args) }),
      }),
    },
  };
  let builds = 0;
  const real = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url !== HOOK) return real(String(url).replace('https://api.notion.com', origin), options);
    builds++;
    return Response.json({ success: true, result: { build_uuid: 'synthetic' } });
  });
  t.mock.method(console, 'info', () => {});
  const post = (payload, token = env.NOTION_WEBHOOK_TOKEN) => {
    const body = JSON.stringify(payload);
    return worker.fetch(
      new Request('https://api.example/internal/notion-webhook', {
        method: 'POST',
        body,
        headers: token
          ? {
              'X-Notion-Signature': `sha256=${createHmac('sha256', token).update(body).digest('hex')}`,
            }
          : {},
      }),
      env,
    );
  };
  /** Sends the event Notion would, and rebuilds if the Worker asks for it. */
  const notify = async (slug, type, updated_properties) => {
    builds = 0;
    const response = await post({
      type,
      entity: { type: 'page', id: find(slug).id },
      data: { parent: { type: 'database', data_source_id: SOURCE }, updated_properties },
    });
    assert.equal(response.status, 200);
    if (builds) await build();
    return builds;
  };

  // Setup: Notion sends its token once, the owner reads it, verifies it, and stores it.
  assert.equal((await post({ verification_token: WEBHOOK_TOKEN })).status, 200);
  const [row] = db.prepare('DELETE FROM Notion_webhook_setup RETURNING verification_token').all();
  env.NOTION_WEBHOOK_TOKEN = row.verification_token;
  assert.equal((await post({}, 'another-token')).status, 401);
  assert.equal((await post({}, null)).status, 401);

  const draft = find('hidden-draft');
  draft.properties.Summary = rich('Still writing');
  assert.equal(await notify('hidden-draft', 'page.properties_updated', ['sum']), 0);
  assert.equal(await notify('hidden-draft', 'page.content_updated'), 0);

  draft.properties.Status.select = { name: 'Published' };
  assert.equal(await notify('hidden-draft', 'page.properties_updated', ['st%40t']), 1);
  assert.equal(published()[0], 'hidden-draft');

  find('full-opinion').body = 'Rewritten after publishing.';
  assert.equal(await notify('full-opinion', 'page.content_updated'), 1);
  assert.match(entryPage('full-opinion'), /Rewritten after publishing\./);

  find('full-talk').properties.Status.select = { name: 'Draft' };
  assert.equal(await notify('full-talk', 'page.properties_updated', ['st%40t']), 1);
  assert.ok(!published().includes('full-talk'));
  assert.ok(!has('journal/full-talk/index.html'));
  assert.doesNotMatch(read('journal/index.html'), /full-talk/);
});
