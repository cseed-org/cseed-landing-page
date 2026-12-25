// Renders every page on phones (portrait and landscape), tablets, and desktops in all three
// browser engines -- WebKit (every iOS browser), Chromium (Android Chrome, Samsung Internet,
// in-app browsers), and Firefox -- and checks the phone, portrait tablet, landscape tablet,
// and desktop layouts: no zoom, no clipped or overlapping text, no sideways scrolling, text at
// 14px or more, buttons 44px tall, and heroes at their full height. Saturdays is the one scaled
// page: its board must fill the screen exactly, from the first paint.
//
//   npm run check:mobile [-- <origin>] [--quick | --tablet | --desktop] [--only <text>] [--shots] [--concurrency <n>]
//
// Failures are re-run one at a time before they count, since a busy machine can starve the
// reveal-on-scroll animations. Screenshots of failures are saved to .mobile-check/.
import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const takesValue = new Set(['--only', '--concurrency']);
const valueOf = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const origin =
  args.find((arg, i) => !arg.startsWith('--') && !takesValue.has(args[i - 1])) ??
  'http://localhost:4321';
const quick = args.includes('--quick');
const tablet = args.includes('--tablet');
const desktop = args.includes('--desktop');
const keepAllShots = args.includes('--shots');
const only = valueOf('--only') ?? '';
const concurrency = Number(valueOf('--concurrency') ?? 4);
// Keep previous diagnostics; each run writes to its own directory.
const out = new URL(`../.mobile-check/run-${Date.now()}/`, import.meta.url);
mkdirSync(new URL('shots/', out), { recursive: true });

const routes = readdirSync(new URL('../src/pages/', import.meta.url))
  .filter((file) => file.endsWith('.astro'))
  .map((file) => (file === 'index.astro' ? '/' : `/${file.replace('.astro', '')}/`));
// The journal list and its three newest entries. Entries come from Notion (samples in
// development), so the sitemap is the only list of them.
const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text();
const journal = [...sitemap.matchAll(/<loc>https:\/\/cseed\.co(\/journal\/[^<]*)<\/loc>/g)];
routes.push(...journal.slice(0, 4).map((match) => match[1]));

// CSS viewport sizes of real devices, with separate portrait and landscape tablet layouts.
const device = (name, width, height, kind = 'phone') => ({ name, width, height, kind });
const PORTRAIT = [
  device('iphone-se-1', 320, 568),
  device('galaxy-fold-cover', 344, 882),
  device('galaxy-s', 360, 780),
  device('iphone-se', 375, 667),
  device('iphone-mini', 375, 812),
  device('iphone-14', 390, 844),
  device('iphone-15', 393, 852),
  device('iphone-16-pro', 402, 874),
  device('galaxy-ultra', 412, 915),
  device('iphone-pro-max', 430, 932),
  device('iphone-16-pro-max', 440, 956),
];
const LANDSCAPE = PORTRAIT.filter((d) =>
  [
    'galaxy-fold-cover',
    'iphone-se',
    'iphone-14',
    'galaxy-ultra',
    'iphone-pro-max',
    'iphone-16-pro-max',
  ].includes(d.name),
).map((d) => device(`${d.name}-landscape`, d.height, d.width));
const TABLETS = [
  device('ipad-mini', 768, 1024, 'tablet'),
  device('ipad-mini-landscape', 1024, 768, 'tablet'),
  device('ipad-air', 820, 1180, 'tablet'),
  device('ipad-pro', 1024, 1366, 'tablet'),
  device('ipad-pro-13', 1032, 1376, 'tablet'),
  device('ipad-pro-landscape', 1366, 1024, 'tablet'),
  device('ipad-pro-13-landscape', 1376, 1032, 'tablet'),
  device('ipad-landscape', 1180, 820, 'tablet'),
];
const DESKTOPS = [
  device('narrow-desktop', 1024, 1366, 'desktop'),
  device('desktop-1100', 1100, 800, 'desktop'),
  device('compact-laptop', 1280, 800, 'desktop'),
  device('laptop-1366', 1366, 768, 'desktop'),
  device('laptop', 1440, 900, 'desktop'),
  device('desktop', 1920, 1080, 'desktop'),
];
const pick = (...names) =>
  [...PORTRAIT, ...LANDSCAPE, ...TABLETS, ...DESKTOPS].filter((d) => names.includes(d.name));

// Variants: `text130` renders every font 30% larger, as Android's font size setting or
// Firefox's automatic font sizing can; `dark` is Chromium forcing dark mode on the page, as
// Samsung Internet does; `slow` is a repeat visit on a slow connection, where styles come from
// the cache while the HTML is still arriving, so the browser paints as it parses.
const TABLET_PLAN = [
  ['webkit', 'base', TABLETS],
  ['chromium', 'base', TABLETS],
  ['webkit', 'text130', pick('ipad-pro', 'ipad-pro-landscape')],
  ['chromium', 'text130', pick('ipad-pro', 'ipad-pro-landscape')],
  ['webkit', 'rotate', pick('ipad-pro')],
  ['chromium', 'rotate', pick('ipad-pro')],
];
const DESKTOP_PLAN = [
  ['webkit', 'base', DESKTOPS],
  ['chromium', 'base', DESKTOPS],
  ['firefox', 'base', pick('narrow-desktop', 'laptop-1366', 'desktop')],
  ['webkit', 'rotate', pick('narrow-desktop')],
  ['chromium', 'rotate', pick('narrow-desktop')],
];
const plan = desktop
  ? DESKTOP_PLAN
  : tablet
    ? TABLET_PLAN
    : quick
      ? [
          [
            'webkit',
            'base',
            pick(
              'iphone-se-1',
              'iphone-14',
              'iphone-pro-max-landscape',
              'ipad-pro',
              'ipad-pro-landscape',
              'narrow-desktop',
              'laptop-1366',
            ),
          ],
          [
            'chromium',
            'base',
            pick(
              'galaxy-s',
              'galaxy-ultra-landscape',
              'ipad-pro',
              'ipad-pro-landscape',
              'narrow-desktop',
              'laptop-1366',
              'laptop',
            ),
          ],
          ['firefox', 'base', pick('iphone-14')],
          ['chromium', 'text130', pick('galaxy-s')],
          ['chromium', 'dark', pick('iphone-14')],
          ['chromium', 'slow', pick('galaxy-s')],
        ]
      : [
          ['chromium', 'base', [...PORTRAIT, ...LANDSCAPE, ...TABLETS, ...DESKTOPS]],
          ['webkit', 'base', [...PORTRAIT, ...LANDSCAPE, ...TABLETS, ...DESKTOPS]],
          // Playwright can't emulate a phone in Firefox, so there it covers phone widths.
          ['firefox', 'base', [...PORTRAIT, ...DESKTOPS]],
          ...TABLET_PLAN.filter(([, variant]) => variant !== 'base'),
          ...DESKTOP_PLAN.filter(([, variant]) => variant !== 'base'),
          [
            'chromium',
            'text130',
            pick('galaxy-s', 'iphone-14', 'galaxy-ultra', 'iphone-pro-max-landscape'),
          ],
          ['firefox', 'text130', pick('galaxy-s', 'iphone-14', 'galaxy-ultra')],
          ['chromium', 'dark', pick('iphone-14')],
          ['chromium', 'slow', pick('galaxy-s')],
        ];
const runs = plan
  .flatMap(([engine, variant, devices]) =>
    devices.flatMap((d) =>
      routes.map((route) => ({
        engine,
        variant,
        device: d,
        route,
        id: `${engine} ${variant} ${d.name} ${route}`,
      })),
    ),
  )
  .filter((run) => run.id.includes(only));

let browsers;
try {
  browsers = {
    chromium: await chromium.launch(),
    webkit: await webkit.launch(),
    firefox: await firefox.launch(),
    // Blink's own forced dark mode, the closest stand-in for Samsung Internet's.
    dark: await chromium.launch({ args: ['--blink-settings=forceDarkModeEnabled=true'] }),
  };
} catch (error) {
  console.error(error.message.split('\n')[0]);
  console.error('Install the browsers once with: npx playwright install chromium webkit firefox');
  process.exit(1);
}
const sampler = await browsers.chromium.newPage();

// Before any page script: count frames that painted saturdays' board before its scale was set,
// and hide the Astro dev toolbar so it can't cover anything.
function beforePageScripts() {
  const frames = { painted: 0, unscaled: 0 };
  /** @type {any} */ (window).__frames = frames;
  const tick = () => {
    frames.painted++;
    const scaled = document.documentElement.style.getPropertyValue('--sat-zoom');
    if (document.querySelector('.sat') && !scaled) frames.unscaled++;
    if (document.readyState !== 'complete') requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = 'astro-dev-toolbar { display: none !important; }';
    document.head.append(style);
  });
}

// In the page: a stand-in member wall, since development has no private member export. The names
// are fictional: wrapping, very long, single-word and accented ones, typed in any case.
function fillMemberWall() {
  const wall = document.querySelector('[data-jn-members]');
  wall.replaceChildren();
  const add = (className, text) => {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    wall.append(el);
  };
  for (const letter of 'ABCDEF') {
    add('jn-letter', letter);
    for (const name of [
      'Alex Example',
      'bailey sample',
      'CASEY Long-Example-Surname',
      'Mononym',
      'Élodie Müller-Beispiel',
      'Żaneta Łukasiewicz-Przykładowa',
      'Ana Sofía de los Ángeles Fernández y Ejemplo',
      'Frankie Wolfeschlegelsteinhausenbergerdorff',
    ])
      add('jn-member', name);
  }
}

// In the page: every font a given factor larger.
function enlargeText(scale) {
  const elements = [...document.querySelectorAll('body *')];
  const sizes = elements.map((el) => parseFloat(getComputedStyle(el).fontSize));
  elements.forEach(
    (el, i) => sizes[i] && el.style.setProperty('font-size', `${sizes[i] * scale}px`, 'important'),
  );
}

// In the page: scroll to the bottom and back, so every reveal-on-scroll block triggers.
async function scrollThrough() {
  const paint = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const step = Math.max(200, innerHeight * 0.7);
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    scrollTo(0, y);
    await paint();
    await new Promise((resolve) => setTimeout(resolve, 90));
  }
  scrollTo(0, document.documentElement.scrollHeight);
  await paint();
  await new Promise((resolve) => setTimeout(resolve, 150));
  scrollTo(0, 0);
}

// In the page: the layout's geometry, and where every line of visible text landed.
function measure() {
  const root = document.documentElement;
  const width = root.clientWidth;
  const board = document.querySelector('.sat');
  // Firefox reports zoom as a number too, but only for the element that sets it.
  const zoomOf = (el) => {
    const own = parseFloat(getComputedStyle(el).zoom) || 1;
    return el.parentElement ? own * zoomOf(el.parentElement) : own;
  };
  const fontSize = (el) => parseFloat(getComputedStyle(el).fontSize) * zoomOf(el);
  // On a screen narrower than saturdays' board, its text shrinks with the board.
  const boardWidth = parseFloat(getComputedStyle(root).getPropertyValue('--sat-board')) || 0;
  const smallest = 14 * (boardWidth ? Math.min(1, width / boardWidth) : 1) - 0.01;
  const hero = document.querySelector('[data-program-hero]')?.getBoundingClientRect();
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;height:var(--hero-height)';
  document.body.append(probe);
  const heroToken = probe.getBoundingClientRect().height;
  probe.remove();
  scrollTo(5000, 0);
  const panned = scrollX;
  scrollTo(0, 0);

  const lines = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    if (!node.data.trim() || !el) continue;
    if (el.closest('astro-dev-toolbar, script, style, noscript, [hidden], [aria-hidden="true"]'))
      continue;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width < 1 || r.height < 1) continue;
      // Glyphs fill about the middle half of a line box; display type has very tall ones.
      const inset = r.height / 4;
      lines.push({
        el,
        text: node.data.trim().replace(/\s+/g, ' ').slice(0, 40),
        left: r.left,
        right: r.right,
        top: r.top + inset,
        bottom: r.bottom - inset,
      });
    }
  }

  const clipped = [];
  for (const line of lines) {
    let left = 0;
    let right = width;
    for (let a = line.el.parentElement; a && a !== document.body; a = a.parentElement) {
      if (getComputedStyle(a).overflowX === 'visible') continue;
      const box = a.getBoundingClientRect();
      left = Math.max(left, box.left);
      right = Math.min(right, box.right);
    }
    const over = Math.max(left - line.left, line.right - right);
    if (over > 2) clipped.push(`"${line.text}" by ${Math.round(over)}px`);
  }

  const overlaps = new Set();
  const area = (l) => (l.right - l.left) * (l.bottom - l.top);
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [lines[i], lines[j]];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 0 && h > 0 && (w * h) / Math.min(area(a), area(b)) > 0.3)
        overlaps.add(`"${a.text}" and "${b.text}"`);
    }
  }

  const nav = [];
  const logo = [...document.querySelectorAll('.nav-bar-logo')].find(
    (img) => getComputedStyle(img).display !== 'none',
  );
  if (logo) {
    const mark = logo.getBoundingClientRect();
    // Only what is showing in the bar: on phones the links fold into the menu, which
    // is closed here, leaving the giving month button and the menu button.
    const links = [...document.querySelectorAll('.nav-bar-link, .nav-bar-toggle')]
      .filter((a) => a.getClientRects().length)
      .map((a) => ({
        text: a.textContent.trim() || a.getAttribute('aria-label') || 'menu button',
        box: a.getBoundingClientRect(),
      }));
    links.forEach((link, i) => {
      if (link.box.left < mark.right) nav.push(`"${link.text}" runs into the logo`);
      if (link.box.right > width + 1) nav.push(`"${link.text}" runs off the screen`);
      if (i && link.box.left < links[i - 1].box.right)
        nav.push(`"${links[i - 1].text}" and "${link.text}" overlap`);
    });
  }

  return {
    width,
    height: innerHeight,
    heroHeight: hero?.height,
    heroToken,
    zoomed: [root, ...document.querySelectorAll('body, body *')]
      .filter((el) => !el.closest('.sat'))
      .filter((el) => ![undefined, '', '1', 'normal'].includes(getComputedStyle(el).zoom))
      .map((el) => `<${el.localName} class="${el.className}">`),
    smallText: lines
      .filter((line) => fontSize(line.el) < smallest)
      .map((line) => `"${line.text}" ${fontSize(line.el).toFixed(1)}px`),
    shortButtons: [
      ...document.querySelectorAll(
        '.program-button, .program-hero-actions a, .team-filter, .person-link',
      ),
    ]
      // Alumni waiting behind "show all" have no size yet.
      .filter((el) => el.getClientRects().length)
      .filter((el) => el.getBoundingClientRect().height < 43.9)
      .map(
        (el) => `"${el.textContent.trim() || el.ariaLabel}" ${el.getBoundingClientRect().height}px`,
      ),
    wrappedStats: [...document.querySelectorAll('.ab-stat-value')]
      .filter((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getClientRects().length > 1;
      })
      .map((el) => el.textContent),
    memberFont: document.querySelector('.jn-member')
      ? fontSize(document.querySelector('.jn-member'))
      : undefined,
    splitNames: [...document.querySelectorAll('.jn-member')].flatMap((el) =>
      [...el.textContent.matchAll(/[^\s-]+/g)]
        .filter((word) => {
          const range = document.createRange();
          range.setStart(el.firstChild, word.index);
          range.setEnd(el.firstChild, word.index + word[0].length);
          const rects = [...range.getClientRects()];
          const needed = rects.reduce((sum, r) => sum + r.width, 0);
          return new Set(rects.map((r) => Math.round(r.top))).size > 1 && needed < el.clientWidth;
        })
        .map((word) => word[0]),
    ),
    buildspaceCopy: document.querySelector('.bs-what-copy')?.textContent,
    largestProgramPhoto: Math.max(
      0,
      ...[...document.querySelectorAll('.program-photo')].map(
        (el) => el.getBoundingClientRect().width,
      ),
    ),
    largestBuildherCard: Math.max(
      0,
      ...[...document.querySelectorAll('.bh-event')].map((el) => el.getBoundingClientRect().width),
    ),
    boardWidth,
    boardRendered: board?.getBoundingClientRect().width,
    scrollWidth: document.scrollingElement.scrollWidth,
    panned,
    clipped,
    overlaps: [...overlaps],
    nav,
    unrevealed: [...document.querySelectorAll('[data-reveal]:not(.is-shown)')].filter(
      (el) => !el.closest('[hidden]'),
    ).length,
    frames: /** @type {any} */ (window).__frames,
  };
}

// In the page, on /about-us/: a team card opened with far more on its back than any has today. It
// must still show whose it is, stay off everyone else's card, and hold all its text.
async function openLongTeamCard() {
  const card = document.querySelector('[data-flip-card]');
  const person = card.closest('li');
  const back = card.querySelector('.card-back');
  const teams = back.querySelector('.card-teams');
  const bio = teams.cloneNode();
  bio.className = 'card-bio';
  bio.textContent =
    'I build small robots, bake too much bread, and help new members ship their first projects.';
  back.querySelector('.card-role').textContent =
    'Director of Community Partnerships and Operations';
  teams.textContent = 'Leadership, Buildspace';
  back.querySelector('.card-end').prepend(bio);
  card.querySelector('.card-button').click();
  await new Promise((resolve) => setTimeout(resolve, 800));
  const box = back.getBoundingClientRect();
  const covers = (el) => {
    const other = el.getBoundingClientRect();
    return (
      Math.min(box.right, other.right) - Math.max(box.left, other.left) > 1 &&
      Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top) > 1
    );
  };
  const failures = [];
  if (!card.classList.contains('is-open')) failures.push('it did not open');
  if (covers(person.querySelector('.team-name'))) failures.push('it covers its own name');
  if ([...person.parentElement.children].some((el) => el !== person && covers(el)))
    failures.push("it covers another person's card");
  if (back.scrollHeight > back.clientHeight + 1 || back.scrollWidth > back.clientWidth + 1)
    failures.push('its text is cut off');
  return failures.map((failure) => `open team card: ${failure}`);
}

function expectations({ device: d, variant }, m) {
  const failures = [];
  const landscapeTablet =
    d.kind === 'tablet' && m.width > 900 && m.width > m.height && m.height >= 600;
  const expectedBoard = d.kind === 'desktop' && m.width > 900 ? 1280 : landscapeTablet ? 720 : 390;
  if (d.kind === 'tablet') {
    if (variant !== 'text130' && m.heroHeight > m.height + 2)
      failures.push('hero: tablet hero extends beyond one screen');
    if (m.wrappedStats.length)
      failures.push(`about: statistic split across lines: ${m.wrappedStats.join(', ')}`);
  }
  if (m.memberFont > (variant === 'text130' ? 23 : 17.5))
    failures.push(`join: member names are too large (${m.memberFont}px)`);
  if (m.splitNames.length)
    failures.push(`join: names split mid-word: ${[...new Set(m.splitNames)].join(', ')}`);
  if (
    m.buildspaceCopy &&
    !/find\s+passion,\s+community,\s+and\s+accountability/.test(m.buildspaceCopy)
  )
    failures.push('buildspace: missing spaces around highlighted words');
  if (landscapeTablet) {
    if (m.largestProgramPhoto > m.width * 0.58)
      failures.push('photos: landscape program photos should fit beside their copy');
    if (m.largestBuildherCard > m.width * 0.34)
      failures.push('photos: landscape buildher cards should fit in three columns');
  }
  if (m.heroHeight !== undefined && m.heroHeight < m.heroToken - 1)
    failures.push(`hero: ${m.heroHeight}px tall, expected at least ${m.heroToken}px`);
  if (m.shortButtons.length) failures.push(`tap size: ${m.shortButtons.join('; ')}`);
  if (m.zoomed.length) failures.push(`zoom: used on ${m.zoomed.join(', ')}`);
  if (m.smallText.length)
    failures.push(`small text: ${m.smallText.slice(0, 6).join('; ')} (minimum 14px)`);
  if (m.boardWidth && m.boardWidth !== expectedBoard)
    failures.push(`board: ${d.kind} expected ${expectedBoard}px, got ${m.boardWidth}px`);
  if (m.boardWidth && Math.abs(m.boardRendered - m.width) > 1)
    failures.push(
      `fit: the board renders ${Math.round(m.boardRendered)}px wide on a ${m.width}px screen`,
    );
  if (m.panned > 0 || m.scrollWidth > m.width + 1)
    failures.push(`sideways scroll: the page is ${m.scrollWidth}px wide on a ${m.width}px screen`);
  if (m.frames.unscaled)
    failures.push(
      `first paint: ${m.frames.unscaled} of ${m.frames.painted} frames painted unscaled`,
    );
  if (m.clipped.length) failures.push(`clipped text: ${m.clipped.slice(0, 6).join('; ')}`);
  if (m.overlaps.length) failures.push(`overlapping text: ${m.overlaps.slice(0, 6).join('; ')}`);
  if (m.nav.length) failures.push(`nav: ${m.nav.join('; ')}`);
  if (m.unrevealed) failures.push(`reveal: ${m.unrevealed} blocks never appeared on scrolling`);
  return failures;
}

// Forced dark mode changes only what's painted, not computed styles, so sample a screenshot
// of the footer's yellow ground (its bottom-right padding) and require it to stay light.
async function footerBrightness(page) {
  await page.evaluate(() =>
    document.querySelector('.site-footer').scrollIntoView({ block: 'end' }),
  );
  const box = await page.locator('.site-footer').boundingBox();
  const shot = await page.screenshot({
    clip: { x: box.x + box.width - 16, y: box.y + box.height - 14, width: 12, height: 10 },
  });
  return sampler.evaluate(
    async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = new OffscreenCanvas(img.width, img.height);
      const context = canvas.getContext('2d');
      context.drawImage(img, 0, 0);
      const data = context.getImageData(0, 0, img.width, img.height).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += (data[i] + data[i + 1] + data[i + 2]) / 3;
      return Math.round(sum / (data.length / 4));
    },
    `data:image/png;base64,${shot.toString('base64')}`,
  );
}

async function firstPaintOnSlowRepeatVisit(context, page, route) {
  await page.goto(origin + route, { waitUntil: 'load', timeout: 90000 });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 20 * 1024,
    uploadThroughput: 20 * 1024,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.goto(origin + route, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => document.readyState !== 'loading', null, { timeout: 90000 });
  const frames = await page.evaluate(() => /** @type {any} */ (window).__frames);
  return frames.unscaled
    ? [`first paint: ${frames.unscaled} of ${frames.painted} frames painted unscaled`]
    : [];
}

async function check(run, screenshot) {
  const { engine, variant, device: d, route } = run;
  const emulated = d.kind !== 'desktop' && engine !== 'firefox';
  const context = await browsers[variant === 'dark' ? 'dark' : engine].newContext({
    viewport: { width: d.width, height: d.height },
    deviceScaleFactor: d.kind === 'desktop' ? 1 : 2,
    isMobile: emulated,
    hasTouch: emulated,
  });
  try {
    await context.addInitScript(beforePageScripts);
    const page = await context.newPage();
    if (variant === 'slow') return await firstPaintOnSlowRepeatVisit(context, page, route);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]));
    const response = await page.goto(origin + route, { waitUntil: 'load', timeout: 90000 });
    if (response?.status() !== (route === '/404/' ? 404 : 200))
      return [`status ${response?.status()}`];
    await page.evaluate(() => document.fonts.ready);
    if (route === '/join/') await page.evaluate(fillMemberWall);
    if (variant === 'text130') await page.evaluate(enlargeText, 1.3);
    await page.evaluate(scrollThrough);
    await page.waitForTimeout(1400); // reveal transitions
    const failures = expectations(run, await page.evaluate(measure));
    if (variant === 'rotate') {
      // Rotate the same document both ways to catch stale scale and hero dimensions.
      for (const viewport of [
        { width: d.height, height: d.width },
        { width: d.width, height: d.height },
      ]) {
        await page.setViewportSize(viewport);
        await page.evaluate(scrollThrough);
        await page.waitForTimeout(1400);
        failures.push(
          ...expectations(run, await page.evaluate(measure)).map(
            (failure) => `${viewport.width}x${viewport.height} after rotation: ${failure}`,
          ),
        );
      }
    }
    if (route === '/about-us/') failures.push(...(await page.evaluate(openLongTeamCard)));
    if (errors.length) failures.push(`script error: ${errors.join(' | ')}`);
    if (variant === 'dark') {
      const brightness = await footerBrightness(page);
      if (brightness < 130)
        failures.push(`dark: the page was recolored (brightness ${brightness})`);
      await page.evaluate(() => scrollTo(0, 0));
    }
    if (screenshot || keepAllShots) {
      const name = run.id.replace(/[^a-z0-9]+/gi, '-').replace(/-+$/, '');
      await page.screenshot({
        path: fileURLToPath(new URL(`shots/${name}.jpg`, out)),
        type: 'jpeg',
        quality: 60,
        scale: 'css',
      });
    }
    return failures;
  } catch (error) {
    return [`error: ${error.message.split('\n')[0]}`];
  } finally {
    await context.close();
  }
}

async function checkAll(list, workers, screenshot) {
  const queue = [...list];
  const failed = new Map();
  let done = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (queue.length) {
        const run = queue.shift();
        const failures = await check(run, screenshot);
        if (failures.length) failed.set(run, failures);
        if (++done % 50 === 0) console.error(`checked ${done}/${list.length}`);
      }
    }),
  );
  return failed;
}

console.error(`Checking ${runs.length} page views at ${origin}...`);
console.error(`Diagnostics: ${fileURLToPath(out)}`);
const firstPass = await checkAll(runs, concurrency, false);
const failed = firstPass.size ? await checkAll([...firstPass.keys()], 1, true) : new Map();
for (const browser of Object.values(browsers)) await browser.close();

const report = [...failed].map(([run, failures]) => `${run.id}\n  ${failures.join('\n  ')}`);
writeFileSync(
  new URL('report.md', out),
  `# Mobile check: ${runs.length} page views, ${failed.size} failed\n\n${report.join('\n\n')}\n`,
);
if (failed.size) {
  console.error(`\n${report.join('\n\n')}\n`);
  console.error(
    `Mobile check failed for ${failed.size} of ${runs.length} page views. Screenshots are in ${fileURLToPath(new URL('shots/', out))}.`,
  );
  process.exit(1);
}
const count = (key) => new Set(runs.map(key)).size;
console.log(
  `Mobile check passed for ${runs.length} page views: ${count((r) => r.route)} pages, ${count((r) => r.device.name)} screen sizes, ${count((r) => r.engine)} browser engines, ${count((r) => r.variant)} variants.`,
);
