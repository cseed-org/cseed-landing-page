// Every program hero must end at the same line, and its copy must fit inside it.
//
//   npm run check:heroes [-- <origin>]      (needs the dev server: npm run dev)
//
// Measures the dev-only fixture in src/dev/program-hero.astro, every page that renders
// ProgramHero (so a converted page is covered as soon as it exists), and saturdays by day and
// by night: it keeps its own hero, but must end at the same line.
import { readdirSync } from 'node:fs';
import { chromium } from 'playwright';

const origin = process.argv[2] ?? 'http://localhost:4321';
const FIXTURES = ['galaxy', 'pond', 'paper', 'paper-short'].map((v) => `/dev/program-hero/${v}/`);
const pages = readdirSync(new URL('../src/pages/', import.meta.url))
  .filter((file) => file.endsWith('.astro') && file !== '404.astro')
  .map((file) => (file === 'index.astro' ? '/' : `/${file.replace('.astro', '')}/`));
// Heroes that don't use ProgramHero: their own selectors, and no shared title position.
const OWN_HERO = {
  '/saturdays/?time=day': {
    hero: '.sat-hero',
    copy: '.sat-hero-copy',
    photo: '.sat-polaroid--hero',
  },
  '/saturdays/?time=night': {
    hero: '.sat-hero',
    copy: '.sat-hero-copy',
    photo: '.sat-polaroid--hero',
  },
};
const SHARED = { hero: '[data-program-hero]', copy: '[data-program-hero-copy]' };
// Where all heroes must match.
const SIZES = [
  [390, 844],
  [768, 1024],
  [1366, 768],
  [1920, 1080],
  [2560, 1440],
];
// Too short for the copy (a landscape phone, and 1366x768 at 200% browser zoom): the hero
// may grow here, but nothing may be cut off.
const SHORT = [
  [844, 390],
  [683, 384],
];

const failures = [];
const routes = Object.keys(OWN_HERO);
await Promise.all(
  [...FIXTURES, ...pages].map(async (route) => {
    const response = await fetch(origin + route);
    const html = await response.text();
    const isFixture = FIXTURES.includes(route);
    if (!response.ok) failures.push(`${route}: status ${response.status}`);
    else if (/data-program-hero[^>]*data-fit|data-fit[^>]*data-program-hero/.test(html))
      return; // sized to its content on purpose
    else if (html.includes('data-program-hero')) routes.push(route);
    else if (isFixture) failures.push(`${route}: the fixture has no ProgramHero`);
    if (isFixture && !/name="robots" content="noindex"/.test(html))
      failures.push(`${route}: the fixture must be noindex`);
  }),
);

// In the page: where the hero and its copy landed, in document coordinates.
function measure(selectors) {
  const heroes = document.querySelectorAll(selectors.hero);
  const hero = heroes[0];
  const box = hero.getBoundingClientRect();
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;height:var(--hero-height)';
  document.body.append(probe);
  const token = probe.getBoundingClientRect().height;
  probe.remove();
  const nav = document.querySelector('.nav-bar').getBoundingClientRect().bottom;

  const outside = [];
  const check = (rect, name) => {
    if (rect.width < 1 || rect.height < 1) return;
    const over = Math.max(
      box.left - rect.left,
      rect.right - box.right,
      rect.bottom - box.bottom,
      nav - rect.top,
    );
    if (over > 1) outside.push(`${name} by ${Math.round(over)}px`);
  };
  const copy = hero.querySelector(selectors.copy);
  for (const el of copy.querySelectorAll('*')) {
    check(el.getBoundingClientRect(), `<${el.localName}>`);
    if (getComputedStyle(el).overflow !== 'visible' && el.scrollHeight > el.clientHeight + 1)
      outside.push(`<${el.localName}> clips its content`);
  }
  // Text can stick out of its element, so measure the lines themselves too.
  const text = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const range = document.createRange();
    range.selectNodeContents(text.currentNode);
    for (const rect of range.getClientRects())
      check(rect, `"${text.currentNode.data.trim().slice(0, 30)}"`);
  }
  const photo = selectors.photo && hero.querySelector(selectors.photo).getBoundingClientRect();
  if (photo && photo.top < copy.querySelector('a').getBoundingClientRect().bottom)
    outside.push('the photo covers the button');
  return {
    count: heroes.length,
    top: box.top + scrollY,
    bottom: box.bottom + scrollY,
    token,
    title: copy.querySelector('h1').getBoundingClientRect().top + scrollY,
    outside: [...new Set(outside)],
    sideways: document.scrollingElement.scrollWidth - document.documentElement.clientWidth,
  };
}

const browser = await chromium.launch();
const results = [];
const queue = routes.flatMap((route) =>
  [...SIZES, ...SHORT].map((size) => ({ route, size, short: SHORT.includes(size) })),
);
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const run = queue.shift();
      const [width, height] = run.size;
      const page = await browser.newPage({
        viewport: { width, height },
        reducedMotion: 'reduce',
      });
      // No live reload: it would navigate away mid-measurement.
      await page.routeWebSocket(/.*/, () => {});
      await page.goto(origin + run.route, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      results.push({
        ...run,
        ...(await page.evaluate(measure, OWN_HERO[run.route] ?? SHARED)),
      });
      await page.close();
    }
  }),
);
await browser.close();

for (const r of results) {
  const where = `${r.route} at ${r.size.join('x')}`;
  if (r.count !== 1) failures.push(`${where}: ${r.count} program heroes, expected 1`);
  if (Math.abs(r.top) > 1) failures.push(`${where}: starts ${Math.round(r.top)}px down the page`);
  if (r.outside.length)
    failures.push(`${where}: overflows the hero: ${r.outside.slice(0, 5).join('; ')}`);
  if (r.sideways > 1) failures.push(`${where}: ${r.sideways}px of sideways scroll`);
  if (r.bottom - r.top < r.token - 1) failures.push(`${where}: ends above --hero-height`);
  if (!r.short && r.bottom - r.top > r.token + 1)
    failures.push(
      `${where}: the copy doesn't fit; the hero grew ${Math.round(r.bottom - r.top - r.token)}px past --hero-height`,
    );
}
for (const size of SIZES) {
  const at = results.filter((r) => r.size === size);
  for (const [key, label] of [
    ['bottom', 'heroes end'],
    ['title', 'titles start'],
  ]) {
    const compared = key === 'title' ? at.filter((r) => !OWN_HERO[r.route]) : at;
    const values = compared.map((r) => r[key]);
    if (Math.max(...values) - Math.min(...values) > 1)
      failures.push(
        `${size.join('x')}: ${label} at different places: ${compared.map((r) => `${r.route} ${r[key].toFixed(1)}`).join(', ')}`,
      );
    else if (key === 'bottom')
      console.log(`${size.join('x')}: ${at.length} heroes end at ${values[0]?.toFixed(1)}px`);
  }
}

if (failures.length) {
  console.error(`\nHero check failed:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`Hero check passed for ${routes.sort().join(', ')}`);
