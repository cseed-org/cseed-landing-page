// The journal's Notion source, against a fake Notion. Needs Node 22.18 or newer, which runs
// the .ts files directly.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import sharp from 'sharp';
import { loadJournal } from '../src/data/journal.ts';
import { TEAM } from '../src/data/community.ts';
import {
  arrange,
  longDate,
  shortDate,
  topicsInUse,
  topicText,
} from '../src/data/journal/front-page.ts';
import { renderMarkdown, safeHref } from '../src/data/journal/markdown.ts';

const SOURCE = '11111111-2222-3333-4444-555555555555';
const TOKEN = 'synthetic-token';
const IMAGE = 'https://files.example/photo.png?X-Amz-Signature=private-signature&a=1';

// ---- Rendering -------------------------------------------------------------------------

const local = { src: '/images/journal/a.webp', width: 1200, height: 800 };
const render = (markdown, options) => renderMarkdown(markdown, { image: () => local, ...options });

// Every tag the renderer may write, attributes included. Anything else fails, whatever it is.
const ATTR = '"[^"<>]*"';
const ALLOWED = new RegExp(
  `</?(?:p|h2|h3|h4|strong|em|s|del|u|code|pre|ul|ol|li|blockquote|details|summary|table|thead|tbody|tr|th|td|figcaption|div|span|figure|aside)>` +
    `|<(?:br|hr|/a)>` +
    `|<ol (?:start|type)=${ATTR}>|<t[hd] align=${ATTR}>|<span aria-hidden="true">` +
    `|<(?:div|figure|aside) class="journal-[a-z]+">` +
    `|<input (?:type="checkbox"|disabled(?:="")?|checked(?:="")?| )+>` +
    `|<img src="/images/journal/a\\.webp" alt=${ATTR} width="1200" height="800" loading="lazy" decoding="async">` +
    `|<a href="(?:https?://|mailto:|/|#)[^"<>]*"(?: target="_blank" rel="noopener noreferrer")?>`,
  'g',
);
function assertSafe(html, source) {
  const rest = html.replace(ALLOWED, '');
  assert.doesNotMatch(rest, /[<>]/, `unexpected markup from ${source}\n${html}`);
}

test('script tags, event handlers and unsafe links are neutralised', () => {
  const attacks = [
    '<script>alert(1)</script>',
    '<SCRIPT src="https://evil.example/x.js"></SCRIPT>',
    'text <script>alert(1)</script> text',
    '<img src=x onerror=alert(1)>',
    '<svg/onload=alert(1)>',
    '<p onclick="alert(1)">hi</p>',
    '<b onmouseover="alert(1)">hi</b>',
    '<b onmouseover=alert(1)>hi</b>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<style>*{display:none}</style>',
    '<base href="https://evil.example/">',
    '<!-- <script>alert(1)</script> -->',
    '<callout icon="<script>alert(1)</script>">\nhi\n</callout>',
    '<callout icon="💡"><script>alert(1)</script></callout>',
    '<toggle>\n<script>alert(1)</script>\n\n<script>alert(2)</script>\n</toggle>',
    '<columns>\n<column>\n<script>alert(1)</script>\n</column>\n<column>\nb\n</column>\n</columns>',
    '<code><script>alert(1)</script></code>',
    '<mention url="user://x"><script>alert(1)</script></mention>',
    '```html\n<script>alert(1)</script>\n```',
    '    <script>alert(1)</script>',
    '- <script>alert(1)</script>',
    '| a |\n| --- |\n| <script>alert(1)</script> |',
    '<table>\n<tr>\n<td>\n<script>alert(1)</script>\n</td>\n</tr>\n</table>',
    '<equation><script>alert(1)</script></equation>',
    '![" onerror="alert(1)](https://files.example/a.png)',
    '![<script>alert(1)</script>](https://files.example/a.png)',
    '<image source="https://files.example/a.png">" onload="alert(1)</image>',
    '[x](https://ok.example/"onclick="alert(1))',
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '[x](<java\tscript:alert(1)>)',
    '[x](&#106;avascript:alert(1))',
    '[x](data:text/html,<script>alert(1)</script>)',
    '[x](vbscript:msgbox(1))',
    '<javascript:alert(1)>',
    '[x]: javascript:alert(1)\n\n[x]',
    '<bookmark source="javascript:alert(1)" />',
    '<embed source="data:text/html,x">caption</embed>',
    '<link-preview url="javascript:alert(1)" source="x" />',
    '<b><b><b><script>',
    '<columns><columns><columns>',
    '\\<script>alert(1)\\</script>',
    '&lt;script&gt;alert(1)&lt;/script&gt;',
    '<b>&lt;script&gt;</b>',
  ];
  for (const attack of attacks) {
    const html = render(attack);
    assertSafe(html, attack);
    assert.doesNotMatch(html, /href="(?:javascript|data|vbscript)/i, attack);
  }
  // Pieces of attacks inside every container, nested and cut short.
  const wrappers = ['<b>', '<span color="red">', '<quote>\n', '<toggle>\n', '<li>', '<callout>\n'];
  for (const attack of attacks) {
    for (const wrapper of wrappers) {
      const name = /\w+/.exec(wrapper)[0];
      assertSafe(render(`${wrapper}${attack}\n</${name}>`), wrapper + attack);
      assertSafe(render(wrapper + attack), wrapper + attack);
      assertSafe(render(attack.slice(0, -3) + wrapper + attack), attack + wrapper);
    }
  }
});

test('only http, https, mailto and relative links survive', () => {
  for (const [href, expected] of [
    ['https://example.com/a', 'https://example.com/a'],
    ['http://example.com/', 'http://example.com/'],
    ['mailto:questions@cseed.co', 'mailto:questions@cseed.co'],
    ['/join/', '/join/'],
    ['#top', '#top'],
    ['https://cseed.co/join/', '/join/'],
    ['javascript:alert(1)', undefined],
    [' java\nscript:alert(1)', undefined],
    ['data:text/html,x', undefined],
    ['file:///etc/passwd', undefined],
    ['https://', undefined],
  ]) {
    assert.equal(safeHref(href), expected, href);
  }
  assert.match(render('[x](javascript:alert(1)) y'), /^<p>x y<\/p>$/);
});

test('Notion text styles, lists and headings render', () => {
  assert.equal(
    render('# One\n\n## Two\n\n<h3 color="blue">\nThree\n</h3>'),
    '<h2>One</h2>\n<h2>Two</h2>\n<h3>Three</h3>',
  );
  assert.equal(
    render('<b>bold <i>both</i></b> <s>gone</s> <u>line</u> <code><b>x</code><br />next'),
    '<p><strong>bold <em>both</em></strong> <s>gone</s> <u>line</u> <code>&lt;b&gt;x</code><br>next</p>',
  );
  assert.equal(render('a <span color="red">red</span> word'), '<p>a red word</p>');
  assert.equal(render('due <date start="2026-12-23" />'), '<p>due Dec 23, 2026</p>');
  assert.equal(render('by <mention url="user://x">Ada</mention>'), '<p>by Ada</p>');
  assert.equal(render('5 \\< 6 & 7 \\<script>'), '<p>5 &lt; 6 &amp; 7 &lt;script&gt;</p>');
  assert.match(render('- a\n  - b\n- c'), /<ul>\s*<li>a\s*<ul>\s*<li>b<\/li>\s*<\/ul>/);
  assert.equal(
    render('<ul>\n<li color="blue">\nItem\n\nchild\n</li>\n</ul>'),
    '<ul>\n<li>Item\n<p>child</p>\n</li>\n</ul>',
  );
  assert.equal(
    render('<quote color="gray">\nSaid\n\n- point\n</quote>'),
    '<blockquote><p>Said</p>\n<ul>\n<li>point</li>\n</ul>\n</blockquote>',
  );
  assert.equal(
    render('<toggle>\nTitle\n\nBody\n</toggle>'),
    '<details><summary>Title</summary>\n<p>Body</p>\n</details>',
  );
  assert.equal(
    render('<callout icon="💡" color="yellow_bg">\nNote\n\n<quote>\nq\n</quote>\n</callout>'),
    '<aside class="journal-callout"><span aria-hidden="true">💡</span>\n<div><p>Note</p>\n<blockquote><p>q</p>\n</blockquote>\n</div></aside>',
  );
  assert.match(render('| a |\n| --- |\n| b |'), /^<div class="journal-table"><table>/);
  // Tags inside fenced code are text, and do not close the block around them.
  assert.equal(
    render('<callout>\n```\n</callout>\n```\n</callout>'),
    '<aside class="journal-callout"><div><pre><code>&lt;/callout&gt;</code></pre>\n</div></aside>',
  );
});

test('images, captions and side by side photos render', () => {
  const photo = render('before\n\n![a <b>big</b> day](https://files.example/a.png)\n\nafter');
  assert.match(
    photo,
    /^<p>before<\/p>\n<figure class="journal-photo"><img src="\/images\/journal\/a.webp" alt="a big day" width="1200" height="800"/,
  );
  assert.match(
    photo,
    /<figcaption>a <strong>big<\/strong> day<\/figcaption><\/figure>\n<p>after<\/p>$/,
  );

  for (const source of [
    '![polaroid: week two](https://files.example/a.png)',
    '![Polaroid:week two](https://files.example/a.png)',
    '<image source="https://files.example/a.png" color="gray">polaroid: week two</image>',
  ]) {
    // An early draft's style: the prefix goes, the photo is like any other.
    const old = render(source);
    assert.match(old, /^<figure class="journal-photo">.*alt="week two"/);
    assert.match(old, /<figcaption>week two<\/figcaption>/);
  }
  assert.doesNotMatch(render('![](https://files.example/a.png)'), /figcaption/);

  const column = (text) => `<column ratio="50">\n${text}\n</column>\n`;
  const image = '![one](https://files.example/a.png)';
  const pair = render(`<columns>\n${column(image)}${column(image)}</columns>`);
  assert.match(pair, /^<div class="journal-fade">\n<figure/);
  assert.equal(pair.match(/<figure/g).length, 2);
  assert.equal(pair.match(/<figcaption>one<\/figcaption>/g).length, 2);
  // Only exactly two lone photos fade.
  for (const columns of [
    column(image).repeat(3),
    column(`${image}\n\n${image}`) + column(image),
    column(`${image}\n\nwords\n\n${image}`) + column(image),
  ]) {
    assert.match(render(`<columns>\n${columns}</columns>`), /^<div class="journal-columns">/);
  }
  assert.match(
    render(`<columns>\n${column(image)}${column('words')}</columns>`),
    /^<div class="journal-columns">/,
  );
  // A photo that could not be used leaves the other one on its own, not beside a gap.
  let calls = 0;
  const single = render(`<columns>\n${column(image)}${column(image)}</columns>`, {
    image: () => (calls++ ? local : undefined),
  });
  assert.match(single, /^<figure class="journal-photo">/);
});

test('embeds become links; expiring files and private blocks are left out with a warning', () => {
  assert.equal(
    render('<embed source="https://www.youtube.com/watch?v=1&amp;t=2" />'),
    '<p><a href="https://www.youtube.com/watch?v=1&amp;t=2" target="_blank" rel="noopener noreferrer">youtube.com</a></p>',
  );
  assert.match(render('<bookmark source="https://example.com/">\nRead\n</bookmark>'), />Read<\/a>/);
  for (const source of [
    '<pdf source="https://x.s3.us-west-2.amazonaws.com/a.pdf?X-Amz-Expires=3600">Plan</pdf>',
    '<page url="https://notion.so/x">\nPrivate officer notes\n</page>',
    '<database url="https://notion.so/x">Private</database>',
    '<unknown url="https://notion.so/x" alt="thing"/>',
  ]) {
    const warnings = [];
    assert.equal(render(source, { warn: (message) => warnings.push(message) }), '', source);
    assert.equal(warnings.length, 1, source);
    assert.doesNotMatch(warnings[0], /https?:|Private/);
  }
});

// ---- Loading ---------------------------------------------------------------------------

const rich = (text) => ({ type: 'rich_text', rich_text: text ? [{ plain_text: text }] : [] });
let nextId = 1;
function page(slug, changes = {}, extra = {}) {
  const id = `00000000-0000-0000-0000-${String(nextId++).padStart(12, '0')}`;
  return {
    id,
    created_time: `2026-01-01T00:00:00.${String(nextId).padStart(3, '0')}Z`,
    in_trash: false,
    properties: {
      Name: { type: 'title', title: [{ plain_text: `Title of ${slug}` }] },
      Slug: rich(slug),
      Status: { type: 'status', status: { name: 'Published' } },
      'Published date': { type: 'date', date: { start: '2026-12-01' } },
      Type: { type: 'select', select: { name: 'Opinion' } },
      Topics: { type: 'multi_select', multi_select: [{ name: 'Building' }] },
      Summary: rich('A summary'),
      Author: rich('Someone Unlisted'),
      'Author role': rich('guest'),
      'Author photo': { type: 'files', files: [] },
      Cover: { type: 'files', files: [] },
      Featured: { type: 'checkbox', checkbox: false },
      Speaker: rich(''),
      Event: rich(''),
      'Event date': { type: 'date', date: null },
      Quote: rich(''),
      'Signed by': rich(''),
      ...changes,
    },
    ...extra,
  };
}
const on = (start) => ({ 'Published date': { type: 'date', date: start ? { start } : null } });
const files = (url) => ({ type: 'files', files: [{ type: 'file', file: { url } }] });
const png = await sharp({
  create: { width: 1500, height: 1000, channels: 3, background: '#f5d140' },
})
  .withExif({ IFD0: { Copyright: 'private-exif' } })
  .png()
  .toBuffer();

/** Loads the journal from a fake Notion holding `pages`. */
async function load(t, pages, { bodies = {}, images = {}, before, schema, config } = {}) {
  const warnings = [];
  const requests = [];
  const sleeps = [];
  t.mock.method(globalThis, 'fetch', async (input, options = {}) => {
    const url = new URL(input);
    requests.push({ url, options });
    const early = before?.(url, options, requests);
    if (early) return early;
    if (url.origin !== 'https://api.notion.com') {
      const image = images[url.href] ?? images['*'];
      return typeof image === 'function' ? image() : new Response(image ?? png);
    }
    assert.equal(options.headers.Authorization, `Bearer ${TOKEN}`);
    assert.equal(options.headers['Notion-Version'], '2026-12-01');
    const id = /^\/v1\/pages\/([^/]+)\/markdown$/.exec(url.pathname)?.[1];
    if (id) {
      const slug = pages.find((entry) => entry.id === id).properties.Slug.rich_text[0].plain_text;
      const body = bodies[slug] ?? 'Hello';
      return Response.json({ truncated: false, ...(body.markdown ? body : { markdown: body }) });
    }
    if (url.pathname === `/v1/data_sources/${SOURCE}`) {
      return Response.json({ properties: schema ?? page('schema').properties });
    }
    assert.equal(url.pathname, `/v1/data_sources/${SOURCE}/query`);
    return Response.json({ results: pages, has_more: false, next_cursor: null });
  });
  const journal = await loadJournal({
    token: TOKEN,
    dataSourceId: SOURCE,
    warn: (message) => warnings.push(message),
    sleep: async (ms) => sleeps.push(ms),
    ...config,
  });
  return {
    ...journal,
    slugs: journal.entries.map((entry) => entry.slug),
    warnings,
    requests,
    sleeps,
  };
}

test('drafts never appear, even if Notion returns them', async (t) => {
  const status = (name) => ({ Status: { type: 'status', status: name && { name } } });
  const { slugs, requests } = await load(t, [
    page('live'),
    page('draft', status('Draft')),
    page('review', status('In review')),
    page('lowercase', status('published')),
    page('no-status', status(null)),
    page('trashed', {}, { in_trash: true }),
    page('archived', {}, { is_archived: true }),
  ]);
  assert.deepEqual(slugs, ['live']);
  const query = requests.find(({ url }) => url.pathname.endsWith('/query'));
  assert.deepEqual(JSON.parse(query.options.body).filter, {
    property: 'Status',
    status: { equals: 'Published' },
  });
  assert.ok(query.url.searchParams.getAll('filter_properties').includes('Author role'));
  // No draft's content is even requested.
  assert.equal(requests.filter(({ url }) => url.pathname.endsWith('/markdown')).length, 1);
});

test('bad and duplicate slugs, unknown types, missing titles and dates are skipped with a warning', async (t) => {
  const bad = ['Upper-Case', 'has space', '-start', 'end-', 'a--b', '../up', 'a/b', 'é', ''];
  const { slugs, warnings } = await load(t, [
    page('first', on('2026-01-01')),
    page('first', on('2026-06-01')),
    ...bad.map((slug) => page(slug)),
    page('untitled', { Name: { type: 'title', title: [] } }),
    page('undated', on(null)),
    page('unknown-type', { Type: { type: 'select', select: { name: 'Announcement' } } }),
    page('no-type', { Type: { type: 'select', select: null } }),
    page('impossible', on('2026-02-31')),
    page('last', on('2026-02-01T09:00:00.000-08:00')),
  ]);
  assert.deepEqual(slugs, ['last', 'first']);
  assert.equal(warnings.length, 1 + bad.length + 5);
  assert.ok(warnings.every((line) => /https:\/\/www\.notion\.so\/[0-9a-f]{32}$/.test(line)));
});

test('the older entry keeps a slug that a duplicated page copied', async (t) => {
  const title = (text) => ({ Name: { type: 'title', title: [{ plain_text: text }] } });
  const older = page('same', { ...title('original'), ...on('2026-01-01') });
  const copy = page('same', { ...title('copy'), ...on('2026-12-01') });
  const { entries } = await load(t, [copy, older]);
  assert.deepEqual(
    entries.map((entry) => entry.title),
    ['original'],
  );
});

test('entries are newest first; the newest featured entry wins, else the newest', async (t) => {
  const featured = { Featured: { type: 'checkbox', checkbox: true } };
  const pages = [
    page('a', { ...on('2026-01-01'), ...featured }),
    page('b', { ...on('2026-03-01'), ...featured }),
    page('c', on('2026-05-01')),
  ];
  const marked = await load(t, pages);
  assert.deepEqual(marked.slugs, ['c', 'b', 'a']);
  assert.equal(marked.featured.slug, 'b');
  const unmarked = await load(t, [page('d', on('2026-01-01')), page('e', on('2026-02-01'))]);
  assert.equal(unmarked.featured.slug, 'e');
  const empty = await load(t, []);
  assert.deepEqual([empty.slugs, empty.featured], [[], undefined]);
});

test('talk details show only on talk notes', async (t) => {
  const details = {
    Speaker: rich('Ada'),
    Event: rich('demo day'),
    Quote: rich('Start small.'),
    'Event date': { type: 'date', date: { start: '2026-11-30' } },
  };
  const { entries } = await load(t, [
    page('talk', {
      ...details,
      ...on('2026-12-02'),
      Type: { type: 'select', select: { name: 'Talk notes' } },
    }),
    page('opinion', details),
  ]);
  assert.deepEqual(entries[0].talk, {
    speaker: 'Ada',
    event: 'demo day',
    date: '2026-11-30',
    quote: 'Start small.',
  });
  assert.equal(entries[1].talk, undefined);
  assert.deepEqual([entries[0].type, entries[1].type], ['Talk notes', 'Opinion']);
  assert.deepEqual(entries[0].topics, ['Building']);
});

test('statements come from cseed, not from an officer', async (t) => {
  const type = { Type: { type: 'select', select: { name: 'Statement' } } };
  const { entries, warnings } = await load(t, [
    page('signed', { ...type, 'Signed by': rich('The 2026 officers'), ...on('2026-12-09') }),
    page('bare', {
      ...type,
      Author: rich(''),
      'Author role': rich(''),
      Topics: { type: 'multi_select', multi_select: [] },
      ...on('2026-12-08'),
    }),
    page('opinion', { 'Signed by': rich('Someone'), ...on('2026-12-07') }),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.signedBy),
    ['The 2026 officers', 'The cseed officer team', undefined],
  );
  assert.deepEqual([entries[0].type, entries[0].author], ['Statement', undefined]);
  assert.deepEqual([entries[1].author, entries[1].topics], [undefined, []]);
  assert.equal(entries[2].author.name, 'Someone Unlisted');
  assert.deepEqual(warnings, []);
});

test('the front page uses every entry once and has no part-filled row', () => {
  for (let count = 0; count <= 14; count++) {
    const entries = Array.from({ length: count }, (_, index) => index);
    // The lead can be anywhere in the list, since an older entry can be featured.
    for (const lead of count ? [entries[0], entries.at(-1)] : [undefined]) {
      const { beside, row, briefs, earlier } = arrange(entries, lead);
      const used = [lead, beside, ...row, ...briefs, ...earlier].filter((x) => x !== undefined);
      assert.deepEqual(
        used.toSorted((a, b) => a - b),
        entries,
        `${count}`,
      );
      assert.ok(row.length === 0 || row.length === 3, `${count}`);
      assert.ok(earlier.length === 0 || (row.length === 3 && briefs.length === 2), `${count}`);
      assert.equal(beside === undefined, count < 2);
    }
  }
});

test('topics and dates read as on the front page', () => {
  const entry = (...topics) => ({ type: 'Opinion', topics });
  assert.deepEqual(topicsInUse([entry('startups', 'AI'), entry('Startups'), entry('Design')]), [
    { value: 'ai', label: 'AI' },
    { value: 'design', label: 'Design' },
    { value: 'startups', label: 'Startups' },
  ]);
  assert.equal(topicText(['Building', 'AI', 'buildHER']), 'building, AI, buildHER');
  const now = new Date('2026-12-23T12:00:00Z');
  assert.equal(shortDate('2026-12-18', { now }), 'Dec 18');
  assert.equal(longDate('2026-12-14'), 'December 14, 2026');
  assert.equal(shortDate('2025-12-18', { now }), 'Dec 18, 2025');
  assert.equal(shortDate('2026-12-18', { now, always: true }), 'Dec 18, 2026');
});

test('author photo: the team headshot, else the Notion photo, else none', async (t) => {
  const upload = { 'Author photo': files(IMAGE) };
  const by = (name) => ({ Author: rich(name) });
  const { entries, requests } = await load(t, [
    page('team', { ...by(` ${TEAM[1].name.toUpperCase()} `), ...upload, ...on('2026-12-04') }),
    page('guest', { ...by('Guest'), ...upload, ...on('2026-12-03') }),
    page('plain', { ...by('Guest'), ...on('2026-12-02') }),
    page('nobody', { ...by(''), ...on('2026-12-01') }),
  ]);
  assert.equal(entries[0].author.photo.src, TEAM[1].photo);
  assert.match(entries[1].author.photo.src, /^\/images\/journal\/[0-9a-f]{16}-256\.webp$/);
  assert.equal(entries[1].author.role, 'guest');
  assert.equal(entries[2].author.photo, undefined);
  assert.equal(entries[3].author, undefined);
  assert.equal(requests.filter(({ url }) => url.hostname === 'files.example').length, 1);
});

test('images are resized into local files without metadata, and their links never leak', async (t) => {
  const {
    entries,
    files: made,
    warnings,
  } = await load(t, [page('photos', { Cover: files(IMAGE) })], {
    bodies: { photos: `![polaroid: hi](${IMAGE})` },
  });
  const [{ cover, html }] = entries;
  assert.deepEqual([cover.width, cover.height], [1500, 1000]);
  assert.match(cover.srcset, /-640\.webp 640w, .*-1280\.webp 1280w, .*-1500\.webp 1500w$/);
  assert.match(html, /^<figure class="journal-photo"><img src="\/images\/journal\//);
  assert.doesNotMatch(html, /files\.example|signature/);
  assert.deepEqual(
    [...made.keys()].map((name) => name.replace(/^\w+-/, '')),
    ['640.webp', '1280.webp', '1500.webp'],
  );
  for (const bytes of made.values()) {
    const info = await sharp(bytes).metadata();
    assert.equal(info.format, 'webp');
    assert.equal(info.exif, undefined);
  }
  assert.deepEqual(warnings, []);
});

test('unusable images are dropped with a warning and the entry still publishes', async (t) => {
  const redirect = (location) => () => new Response(null, { status: 302, headers: { location } });
  const cases = {
    svg: [
      'https://files.example/a.svg',
      () => new Response('<svg onload="alert(1)"/>', { headers: { 'Content-Type': 'image/png' } }),
    ],
    html: ['https://files.example/a.png', () => new Response('<script>1</script>')],
    broken: ['https://files.example/b.png', () => new Response(png.subarray(0, 100))],
    missing: ['https://files.example/c.png', () => new Response('private body', { status: 403 })],
    huge: ['https://files.example/d.png', () => new Response(new Uint8Array(26 * 1024 * 1024))],
    offline: [
      'https://files.example/e.png',
      () => {
        throw new Error('private address');
      },
    ],
    http: ['http://files.example/f.png'],
    data: ['data:image/png;base64,AAAA'],
    loopback: ['https://127.0.0.1/a.png'],
    ipv6: ['https://[::1]/a.png'],
    localhost: ['https://localhost/a.png'],
    port: ['https://files.example:8443/a.png'],
    downgrade: ['https://files.example/g.png', redirect('http://files.example/a.png')],
    inward: ['https://files.example/h.png', redirect('https://169.254.169.254/latest')],
    loop: ['https://files.example/i.png', redirect('https://files.example/i.png')],
  };
  for (const [name, [url, response]] of Object.entries(cases)) {
    const {
      entries,
      warnings,
      requests,
      files: made,
    } = await load(t, [page('entry', { Cover: files(url) })], {
      bodies: { entry: `before\n\n![x](${url})\n\nafter` },
      images: { '*': response ?? png },
    });
    assert.equal(entries[0].cover, undefined, name);
    assert.equal(entries[0].html, '<p>before</p>\n<p>after</p>', name);
    assert.equal(warnings.length, 2, name);
    assert.match(warnings.toSorted()[1], /^left out the cover in "entry": /, name);
    assert.doesNotMatch(warnings.join(), /private|files\.example/, name);
    assert.equal(made.size, 0, name);
    assert.ok(
      requests.every(
        ({ url }) => url.protocol === 'https:' && !/^(127|169|\[|localhost)/.test(url.hostname),
      ),
      name,
    );
  }
});

test('missing, partial and malformed credentials', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => assert.fail('no request may be made'));
  const warnings = [];
  const warn = (message) => warnings.push(message);
  const samples = await loadJournal({ development: true, warn });
  assert.ok(samples.entries.length > 2);
  assert.equal(samples.samples, true);
  assert.deepEqual(new Set(samples.entries.map((entry) => entry.type)).size, 3);
  assert.deepEqual(warnings, []);
  for (const entry of samples.entries) {
    assert.match(entry.slug, /^sample-/);
    assert.equal(entry.author?.name, entry.type === 'Statement' ? undefined : 'Sample Officer');
    assert.match(entry.html, /This is sample writing/);
  }
  const production = await loadJournal({ warn });
  assert.deepEqual([production.entries, production.files.size], [[], 0]);
  assert.equal(production.samples, undefined);
  assert.match(warnings[0], /NOT PUBLISHED.*NOTION_TOKEN and NOTION_JOURNAL_DATA_SOURCE_ID/);
  for (const development of [true, false]) {
    for (const config of [
      { token: TOKEN },
      { dataSourceId: SOURCE },
      { token: TOKEN, dataSourceId: '../users' },
    ]) {
      await assert.rejects(loadJournal({ ...config, development, warn }), (error) => {
        assert.match(error.message, /NOTION_JOURNAL_DATA_SOURCE_ID/);
        assert.doesNotMatch(error.message, new RegExp(TOKEN));
        return true;
      });
    }
  }
});

test('a failing Notion fails the build without leaking the response', async (t) => {
  const notion = (respond) => ({
    before: (url) => (url.hostname === 'api.notion.com' ? respond() : undefined),
  });
  for (const [respond, expected, attempts] of [
    [() => new Response('private response', { status: 401 }), /HTTP 401/, 1],
    [() => new Response('private response', { status: 500 }), /HTTP 500/, 5],
    [
      () => {
        throw new Error('private address');
      },
      /could not be reached/,
      5,
    ],
    [() => new Response('private response'), /could not be reached/, 5],
  ]) {
    await assert.rejects(load(t, [], notion(respond)), (error) => {
      assert.match(error.message, expected);
      assert.match(error.message, /retaining the previously deployed site/);
      assert.doesNotMatch(`${error.message}${error.cause ?? ''}`, /private|synthetic/);
      return true;
    });
    assert.equal(globalThis.fetch.mock.callCount(), attempts);
  }
  // Deployment depends on the whole list and every entry's content arriving.
  for (const path of ['/query', '/markdown']) {
    await assert.rejects(
      load(t, [page('a')], {
        before: (url) => url.pathname.endsWith(path) && new Response(null, { status: 503 }),
      }),
      /HTTP 503/,
    );
  }
  const { Slug: _, ...schema } = page('schema').properties;
  await assert.rejects(load(t, [], { schema }), /has no Slug property/);
  // Without it every entry would be skipped, and the journal would empty itself.
  const { Type: __, ...typeless } = page('schema').properties;
  await assert.rejects(load(t, [], { schema: typeless }), /has no Type property/);
});

test('rate limits wait for Retry-After, then carry on', async (t) => {
  let limited = false;
  const { slugs, sleeps } = await load(t, [page('a')], {
    before: () => {
      if (limited) return undefined;
      limited = true;
      return new Response(null, { status: 429, headers: { 'Retry-After': '7' } });
    },
  });
  assert.deepEqual(slugs, ['a']);
  assert.equal(sleeps[0], 7000);
});

test('every page of results is read, and a cut-off list fails', async (t) => {
  const pages = [page('one', on('2026-12-02')), page('two')];
  const query = (respond) => ({
    before: (url, options) =>
      url.pathname.endsWith('/query') &&
      Response.json(respond(JSON.parse(options.body).start_cursor)),
  });
  const { slugs } = await load(
    t,
    pages,
    query((cursor) =>
      cursor
        ? { results: [pages[1]], has_more: false, next_cursor: null }
        : { results: [pages[0]], has_more: true, next_cursor: 'next' },
    ),
  );
  assert.deepEqual(slugs, ['one', 'two']);
  for (const result of [
    { results: [], has_more: true, next_cursor: 'next' },
    { results: [], has_more: true, next_cursor: null },
    { results: [], has_more: false, request_status: { type: 'incomplete' } },
    {},
  ]) {
    await assert.rejects(
      load(
        t,
        pages,
        query(() => result),
      ),
      /incomplete list/,
    );
  }
});

test('truncated pages warn; a page removed during the build is skipped', async (t) => {
  const gone = page('gone');
  const { slugs, warnings } = await load(t, [page('cut'), gone], {
    bodies: { cut: { markdown: 'Hello', truncated: true } },
    before: (url) =>
      url.pathname === `/v1/pages/${gone.id}/markdown` && new Response(null, { status: 404 }),
  });
  assert.deepEqual(slugs, ['cut']);
  assert.deepEqual(warnings.sort(), [
    '"cut" is missing content that Notion could not return. Check the page.',
    'skipped "gone": the page was removed during the build.',
  ]);
});
