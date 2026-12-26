// Local-only regression test. Mock verification and API responses; never write real members.
// Start Astro with PUBLIC_TURNSTILE_SITE_KEY=synthetic and
// PUBLIC_MEMBERSHIP_API_URL=/api/membership, then run this script.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.argv[2] || 'http://127.0.0.1:4321';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
const browser = await chromium.launch({ headless: true });

async function mockTurnstile(page) {
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        window.turnstile = {
          render(el, options) {
            window.verificationOptions = options;
            el.innerHTML = '<div style="width:100%;min-width:300px;height:65px;background:#eee">Verification test widget</div>';
            setTimeout(() => options.callback('token-initial'), 0);
            return 'test-widget';
          },
          reset() { setTimeout(() => window.verificationOptions.callback('token-refreshed'), 0); }
        };
      `,
    }),
  );
}

// Fills in all three steps, leaving the form ready to send.
async function fillForm(page) {
  await page.goto(`${origin}/join/`);
  await page.locator('[data-jn-start]').click();
  await page.locator('[name=first_name]').fill('Synthetic');
  await page.locator('[name=last_name]').fill('Test');
  await page.locator('[name=uw]').fill('synthetic@uw.edu');
  await page.locator('[data-jn-select=grad] [data-jn-select-btn]').click();
  await page.locator('[data-jn-select=grad] [data-value]').first().click();
  await page.locator('#jn-major').click();
  for (const major of ['Informatics', 'Economics'])
    await page.getByRole('option', { name: major, exact: true }).click();
  await page.keyboard.press('Escape');
  await page.locator('button[type=submit]').click();
  await page.locator('[name=why]').fill('Synthetic registration regression test.');
  await page.locator('button[type=submit]').click();
  await page.locator('[data-jn-coc]').evaluate((el) => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event('scroll'));
  });
  await page.locator('[name=coc]').check();
  await page.waitForFunction(() => !!window.verificationOptions);
}

async function openPage(width, touch = false) {
  const page = await browser.newPage({
    viewport: { width, height: 900 },
    hasTouch: touch,
    isMobile: touch,
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Nothing here may reach a real API; each test adds its own replies on top.
  await page.route('**/api/membership**', (route) => route.abort());
  await mockTurnstile(page);
  return { page, errors };
}

async function assertFits(page, width, selector) {
  const problems = await page.evaluate((selector) => {
    const root = document.documentElement;
    const found = root.scrollWidth > root.clientWidth ? ['sideways scroll'] : [];
    for (const el of document.querySelectorAll(selector)) {
      const box = el.getBoundingClientRect();
      if (!box.width) continue;
      if (box.left < 0 || box.right > root.clientWidth + 1)
        found.push(`off screen: ${el.textContent}`);
    }
    return found;
  }, selector);
  assert.deepEqual(problems, [], `layout at ${width}`);
}

// Each width gets its own browser context, so they can run side by side.
const eachWidth = (widths, check) => Promise.all(widths.map(check));

try {
  await eachWidth([320, 390, 1280], async (width) => {
    const { page, errors } = await openPage(width);
    const requests = [];
    await page.route('**/api/membership', async (route) => {
      requests.push(route.request().postDataJSON());
      if (requests.length === 1) await route.abort('connectionfailed');
      else await route.fulfill({ json: { ok: true }, status: 201 });
    });
    await fillForm(page);
    const box = await page.locator('[data-jn-turnstile]').boundingBox();
    assert.ok(box.width >= 300 && box.width <= 321, `widget native size at ${width}: ${box.width}`);
    assert.ok(box.x >= -1 && box.x + box.width <= width + 1, 'widget stays within viewport');
    await page.evaluate(() => window.verificationOptions['expired-callback']());
    await page.waitForFunction(
      () => document.querySelector('[data-jn-verification-status]').hidden,
    );
    await page.locator('button[type=submit]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-jn-status]').textContent.includes('Connection interrupted'),
    );
    // A successful fresh challenge must not erase the failed submission's message.
    await page.evaluate(() => window.verificationOptions.callback('token-retry'));
    assert.equal(await page.locator('[data-jn-status]').isVisible(), true);
    assert.match(await page.locator('[data-jn-status]').textContent(), /original answers/);
    await page.locator('button[type=submit]').click();
    await page.locator('[data-jn-welcome]').waitFor({ state: 'visible' });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].submission_id, requests[1].submission_id);
    assert.equal(requests[1].turnstile_token, 'token-retry');
    for (const request of requests) assert.equal(request.major, 'Informatics, Economics');
    assert.equal(await page.locator('[data-jn-verification]').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(
      `PASS ${width}px: native widget, expiry, network retry, stable submission ID, success`,
    );
    await page.close();
  });

  // Majors: search, several picks, a custom one, the length limit, and what gets sent.
  await eachWidth([320, 390, 1280], async (width) => {
    const touch = width < 760;
    const { page, errors } = await openPage(width, touch);
    const requests = [];
    await page.route('**/api/membership', async (route) => {
      requests.push(route.request().postDataJSON());
      await route.fulfill({ json: { ok: true }, status: 201 });
    });
    const press = (target) => (touch ? target.tap() : target.click());
    const search = page.getByRole('combobox', { name: 'Major or Intended Major' });
    const list = page.locator('#jn-major-list');
    const option = (name) => list.getByRole('option', { name, exact: true });
    const shown = () => list.locator('[role=option]:visible').allInnerTexts();
    const remove = (name) => page.getByRole('button', { name: `Remove ${name}`, exact: true });
    const picks = () => page.locator('[data-jn-picks] button').allInnerTexts();
    const error = page.locator('#jn-major-error');
    const custom = page.locator('#jn-major-other');
    const customError = page.locator('#jn-major-other-error');
    const next = page.locator('button[type=submit]');
    const expanded = () => search.getAttribute('aria-expanded');
    const names = async (expected, message) =>
      assert.deepEqual(
        (await picks()).map((text) => text.replace(/\s*×$/, '')),
        expected,
        message,
      );

    await page.goto(`${origin}/join/`);
    await press(page.locator('[data-jn-start]'));
    await page.waitForTimeout(900); // the form's rise
    await press(next);
    assert.match(await error.textContent(), /Choose your major/);
    assert.equal(await search.getAttribute('aria-invalid'), 'true');

    // The whole list, in order. Opening it chooses nothing.
    await press(search);
    assert.equal(await expanded(), 'true');
    assert.equal(await list.getAttribute('aria-multiselectable'), 'true');
    const all = await shown();
    assert.equal(all.length, 35);
    assert.deepEqual(all.slice(-3), ['Undeclared', 'Intended CSE', 'other...']);
    const listed = all.slice(0, -3);
    assert.deepEqual(
      listed,
      [...listed].sort((a, b) => a.localeCompare(b, 'en')),
    );
    assert.ok(listed.includes('HCDE') && listed.includes('Design'));
    assert.ok(await search.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));

    // Search ignores case and matches inside names; typing is not an answer.
    await search.fill('SCIENCE AND');
    assert.deepEqual(await shown(), [
      'Computer Science and Engineering',
      'Materials Science and Engineering',
      'other...',
    ]);
    assert.equal(await error.isVisible(), true, 'searching does not clear the error');
    await press(option('Materials Science and Engineering'));
    assert.equal(await error.isVisible(), false, 'picking does');
    await press(option('Computer Science and Engineering'));
    assert.equal(await expanded(), 'true', 'stays open between picks');
    assert.equal(
      await option('Computer Science and Engineering').getAttribute('aria-selected'),
      'true',
    );
    await search.fill('economics');
    await press(option('Economics'));
    await assertFits(page, width, '[data-jn-multi] *:not([role=status])');
    // Dismissed by pressing elsewhere: the picks show, in order, and each can be removed.
    await press(page.locator('[data-jn-step-label]'));
    assert.equal(await expanded(), 'false');
    assert.equal(await search.inputValue(), '');
    await names([
      'Materials Science and Engineering',
      'Computer Science and Engineering',
      'Economics',
    ]);
    await press(remove('Computer Science and Engineering'));
    await names(['Materials Science and Engineering', 'Economics']);
    assert.ok(
      await remove('Economics').evaluate((el) => el === document.activeElement),
      'focus stays in the picks',
    );

    // Nothing matches: "other..." is still there and starts from what was typed.
    await press(search);
    await search.fill('Nursing');
    assert.deepEqual(await shown(), ['other...']);
    assert.equal(await page.locator('[data-jn-select-none]').isVisible(), true);
    assert.match(await page.locator('[data-jn-select-status]').textContent(), /No matches/);
    await press(option('other...'));
    assert.ok(await custom.evaluate((el) => el === document.activeElement));
    assert.equal(await custom.inputValue(), 'Nursing');
    await names(['Materials Science and Engineering', 'Economics', 'Nursing']);

    // "other..." with no text is refused, and clears once answered.
    await custom.fill('');
    await press(next);
    assert.match(await customError.textContent(), /Tell us your other major/);
    assert.equal(await custom.getAttribute('aria-invalid'), 'true');
    await custom.fill('Dance');
    assert.equal(await customError.isVisible(), false);

    // 160 characters in all. Nothing is cut short; the form says what is wrong.
    const listedPart = 'Materials Science and Engineering, Economics, ';
    const room = 160 - listedPart.length;
    await custom.fill('x'.repeat(room + 1));
    assert.match(await error.textContent(), /161 characters.*160/);
    assert.equal((await custom.inputValue()).length, room + 1);
    await press(next);
    assert.match(await page.locator('[data-jn-step-label]').textContent(), /step 1/);
    assert.equal(await error.isVisible(), true);
    await assertFits(page, width, '[data-jn-multi] *:not([role=status])');
    await custom.fill('x'.repeat(room));
    assert.equal(await error.isVisible(), false, 'exactly 160 is fine');
    // Too many listed majors get the same message, with the list still open.
    await press(search);
    await page.waitForTimeout(600); // the list unrolling
    assert.ok(
      await custom.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        const hit = document.elementFromPoint(left + width / 2, top + height / 2);
        return !el.closest('[data-jn-select-custom]').contains(hit);
      }),
      'the open list covers the custom field',
    );
    await press(option('Applied and Computational Mathematical Sciences'));
    assert.equal(await error.isVisible(), true);
    await press(option('Applied and Computational Mathematical Sciences'));
    assert.equal(await error.isVisible(), false);
    await custom.fill('  Dance   Studies ');

    // Keyboard alone.
    if (!touch) {
      await search.focus();
      assert.equal(await expanded(), 'false', 'focus alone does not open it');
      await page.keyboard.type('astro');
      const active = () =>
        search.evaluate(
          (el) => document.getElementById(el.getAttribute('aria-activedescendant'))?.textContent,
        );
      assert.match(await active(), /Aeronautics and Astronautics/);
      await page.keyboard.press('ArrowDown');
      assert.match(await active(), /Astronomy/);
      await page.keyboard.press('Enter');
      assert.equal(await option('Astronomy').getAttribute('aria-selected'), 'true');
      await page.keyboard.press('Enter');
      assert.equal(await option('Astronomy').getAttribute('aria-selected'), 'false');
      await page.keyboard.press('Escape');
      assert.equal(await expanded(), 'false');
      assert.ok(await search.evaluate((el) => el === document.activeElement));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      assert.equal(await expanded(), 'false');
      assert.ok(
        await remove('Materials Science and Engineering').evaluate(
          (el) => el === document.activeElement,
        ),
      );
    }
    await names(['Materials Science and Engineering', 'Economics', 'Dance Studies']);

    // The picks survive going on and coming back, and are sent as one string.
    await page.locator('[name=first_name]').fill('Synthetic');
    await page.locator('[name=last_name]').fill('Test');
    await page.locator('[name=uw]').fill('synthetic@uw.edu');
    await press(page.locator('[data-jn-select=grad] [data-jn-select-btn]'));
    await press(page.locator('[data-jn-select=grad] [data-value]').first());
    await press(next);
    await page.locator('[name=why]').fill('Synthetic registration regression test.');
    await press(page.locator('[data-jn-back]'));
    await names(['Materials Science and Engineering', 'Economics', 'Dance Studies'], 'kept');
    await press(next);
    await press(next);
    await page.locator('[data-jn-coc]').evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      el.dispatchEvent(new Event('scroll'));
    });
    await page.locator('[name=coc]').check();
    await page.waitForFunction(() => !!window.verificationOptions);
    await page.waitForTimeout(900);
    await press(next);
    await page.locator('[data-jn-welcome]').waitFor({ state: 'visible' });
    assert.deepEqual(
      requests.map((request) => request.major),
      ['Materials Science and Engineering, Economics, Dance Studies'],
    );
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: majors search, picks, removal, custom, limit, sent string`);
    await page.close();
  });

  // The API asks for the address to be confirmed (EMAIL_CHECK_ENABLED).
  await eachWidth([390, 1280], async (width) => {
    const { page, errors } = await openPage(width);
    const requests = [];
    let failNext = false;
    await page.route('**/api/membership', async (route) => {
      requests.push(route.request().postDataJSON());
      if (failNext) await route.abort('connectionfailed');
      else await route.fulfill({ json: { ok: true, confirmation_required: true }, status: 202 });
      failNext = false;
    });
    const sent = page.locator('[data-jn-sent]');
    const status = page.locator('[data-jn-status]');
    const freshToken = () =>
      page.evaluate(() => window.verificationOptions.callback('token-refreshed'));
    await fillForm(page);
    await page.locator('button[type=submit]').click();
    await page.locator('[data-jn-sent-title]').waitFor({ state: 'visible' });
    assert.match(await sent.textContent(), /synthetic@uw\.edu[\s\S]*24 hours[\s\S]*junk/);
    assert.equal(await page.locator('[data-jn-welcome]').isVisible(), false, 'not a member yet');
    assert.equal(await page.locator('[data-jn-wall]').isVisible(), false);
    assert.equal(await status.isVisible(), false);
    assert.ok(
      await page.evaluate(() => document.activeElement.matches('[data-jn-sent-title]')),
      'focus moves to the new step',
    );
    await page.waitForTimeout(900); // the page-turn animation
    await assertFits(page, width, '[data-jn-sent] *');

    // Resend: the same answers as a new request, and a lost one is retried under its own ID.
    await freshToken();
    failNext = true;
    await page.locator('[data-jn-resend]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-jn-status]').textContent.includes('Connection interrupted'),
    );
    await freshToken();
    await page.locator('[data-jn-resend]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-jn-status]').textContent.includes('new email'),
    );
    assert.equal(requests.length, 3);
    assert.notEqual(requests[1].submission_id, requests[0].submission_id);
    assert.equal(requests[2].submission_id, requests[1].submission_id);
    const answers = ({ submission_id, turnstile_token, ...rest }) => rest;
    assert.deepEqual(answers(requests[2]), answers(requests[0]));

    // Correct the address: every other answer is still there.
    await page.locator('[data-jn-fix-email]').click();
    await page.waitForFunction(() => document.activeElement.name === 'uw');
    await page.locator('[name=uw]').fill('corrected@uw.edu');
    for (let i = 0; i < 2; i++) await page.locator('button[type=submit]').click();
    await freshToken();
    await page.locator('button[type=submit]').click();
    await page.waitForFunction(() =>
      document.querySelector('[data-jn-sent-to]').textContent.includes('corrected@uw.edu'),
    );
    assert.equal(requests.length, 4);
    assert.deepEqual(answers(requests[3]), {
      ...answers(requests[0]),
      uw_email: 'corrected@uw.edu',
    });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: check-your-email step, resend, corrected address`);
    await page.close();
  });

  // The page the emailed link opens.
  await eachWidth([390, 1280], async (width) => {
    const { page, errors } = await openPage(width);
    const token = 'A'.repeat(43);
    const requests = [];
    const replies = [];
    await page.route('**/api/membership/confirm', async (route) => {
      requests.push(route.request().postDataJSON());
      const status = replies.shift();
      if (status) await route.fulfill({ json: { ok: status === 201 }, status });
      else await route.abort('connectionfailed');
    });
    const url = `${origin}/join/confirm/`;
    const button = page.locator('[data-cf-confirm]');
    const view = (name) => page.locator(`[data-cf-view=${name}]`);

    const response = await page.goto(`${url}#${token}`);
    assert.match(await response.text(), /<meta name="robots" content="noindex"/);
    await page.waitForFunction(() => !location.hash);
    assert.equal(page.url(), url, 'the token leaves the address bar');
    assert.ok(!(await page.content()).includes(token), 'and is not written to the page');
    await page.waitForTimeout(300);
    assert.equal(requests.length, 0, 'opening the page confirms nothing');
    assert.ok((await button.boundingBox()).height >= 44);
    await assertFits(page, width, '[data-confirm] *');

    // Failures that may pass keep the button; the token survives them.
    for (const [reply, message] of [
      [undefined, 'Connection interrupted'],
      [503, 'press the button again'],
      [429, 'wait a minute'],
    ]) {
      replies.push(reply);
      await button.click();
      await page.waitForFunction(
        (message) => document.querySelector('[data-cf-status]').textContent.includes(message),
        message,
      );
    }
    // An API from before names were returned: the welcome stays on this page.
    replies.push(201);
    await button.click();
    await view('done').waitFor({ state: 'visible' });
    assert.match(await view('done').innerText(), /joins our members wall/);
    assert.equal(await view('ready').isVisible(), false);
    assert.equal(await view('done').locator('.cf-socials a').count(), 3);
    assert.ok(requests.length === 4 && requests.every((body) => body.token === token));
    await assertFits(page, width, '[data-confirm] *');

    // A second link in the same tab only changes the fragment.
    await page.evaluate(() => (location.hash = 'B'.repeat(43)));
    await view('ready').waitFor({ state: 'visible' });
    replies.push(400);
    await button.click();
    await view('invalid').waitFor({ state: 'visible' });
    assert.equal(requests.at(-1).token, 'B'.repeat(43));
    assert.equal(await view('invalid').locator('a[href="/join/"]').isVisible(), true);
    await assertFits(page, width, '[data-confirm] *');

    // No token at all, and the route missing because the switch is off, read the same.
    await page.goto(url);
    await view('invalid').waitFor({ state: 'visible' });
    await page.goto('about:blank');
    await page.goto(`${url}#${token}`);
    replies.push(404);
    await button.click();
    await view('invalid').waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: confirm page, retries, used link, missing token`);
    await page.close();
  });
  // Confirming hands the name to /join/, which shows it on the wall once.
  await eachWidth([390, 1280], async (width) => {
    const { page, errors } = await openPage(width);
    const requested = [];
    page.on('request', (request) => requested.push(request.url() + (request.postData() ?? '')));
    let reply;
    await page.route('**/api/membership/confirm', (route) =>
      route.fulfill({ json: reply, status: 201 }),
    );
    const confirm = async (json) => {
      reply = json;
      await page.goto('about:blank');
      await page.goto(`${origin}/join/confirm/#${'A'.repeat(43)}`);
      await page.locator('[data-cf-confirm]').click();
    };
    const welcome = page.locator('[data-jn-welcome]');
    const done = page.locator('[data-cf-view=done]');
    const kept = () => page.evaluate(() => sessionStorage.length);
    const assertOrdinary = async (message) => {
      await page.locator('[data-jn-start]').waitFor({ state: 'visible' });
      assert.equal(await welcome.isVisible(), false, message);
      assert.equal(await page.locator('.jn-me').count(), 0, message);
      assert.equal(await kept(), 0, message);
    };

    const name = "Zoë O'Example & Co";
    await confirm({ ok: true, name });
    await page.waitForURL(`${origin}/join/`);
    await welcome.waitFor({ state: 'visible' });
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-jn-welcome]')));
    assert.deepEqual(await page.locator('.jn-me').allTextContents(), [name]);
    assert.match(await page.locator('.jn-find').innerText(), /next daily update/);
    assert.equal(await kept(), 0, 'read once');
    await page.waitForTimeout(900); // the page-turn animation
    await assertFits(page, width, '[data-jn-done] *, .jn-me');
    await page.locator('[data-jn-find]').click();
    await page.waitForFunction(() => {
      const { top, bottom } = document.querySelector('.jn-me.is-found').getBoundingClientRect();
      return top >= 0 && bottom <= innerHeight;
    });
    assert.ok(!requested.some((sent) => /Example/.test(decodeURIComponent(sent))), 'name not sent');
    await page.reload();
    await assertOrdinary('reload');
    await page.goto(`${origin}/code-of-conduct/`);
    await page.goBack();
    await assertOrdinary('back');

    // Blocked, or the address was claimed first: a welcome that doesn't mention the wall.
    await confirm({ ok: true, name: null });
    await done.waitFor({ state: 'visible' });
    assert.doesNotMatch(await done.innerText(), /wall|name|block/i);
    await assertFits(page, width, '[data-confirm] *');

    // Not a plain name: never stored, and never shown if something else stored it.
    await confirm({ ok: true, name: '<img src=x onerror=alert(1)>' });
    await done.waitFor({ state: 'visible' });
    for (const bad of ['<b>Bold</b> Test', 'x'.repeat(202), '   ']) {
      await page.evaluate((bad) => sessionStorage.setItem('cseed-confirmed-name', bad), bad);
      await page.goto(`${origin}/join/`);
      await assertOrdinary(bad.slice(0, 20));
    }

    // Storage blocked by the browser: the confirm page says it all.
    await page.addInitScript(() =>
      Object.defineProperty(window, 'sessionStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      }),
    );
    await confirm({ ok: true, name });
    await done.waitFor({ state: 'visible' });
    assert.match(await done.innerText(), /joins our members wall/);
    await page.goto(`${origin}/join/`);
    await page.locator('[data-jn-start]').waitFor({ state: 'visible' });
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}px: name on the wall once, blocked name, old API, no storage`);
    await page.close();
  });
} finally {
  await browser.close();
}
