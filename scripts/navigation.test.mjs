import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navigation } from '../src/data/navigation.mjs';

const inFooter = (nav) => nav.footer.cseed.some((link) => link.href === '/giving-month/');

test('giving month is highlighted in the nav through March 31, 2027 Pacific time', () => {
  for (const now of ['2026-12-22T12:00:00-08:00', '2027-03-31T23:59:59-07:00']) {
    const nav = navigation(new Date(now));
    assert.equal(nav.highlight?.href, '/giving-month/', now);
    assert.equal(inFooter(nav), false, now);
  }
});

test('from April 1, 2027 Pacific time giving month is only in the footer', () => {
  for (const now of ['2027-04-01T00:00:00-07:00', '2027-06-01T12:00:00-07:00']) {
    const nav = navigation(new Date(now));
    assert.equal(nav.highlight, null, now);
    assert.equal(inFooter(nav), true, now);
  }
});

test('the journal is linked only from the footer, and only once it has entries', () => {
  const now = new Date('2026-12-22T12:00:00-08:00');
  const hrefs = (links) => links.map((link) => link.href);
  const { links, highlight, footer } = navigation(now, { journal: true });
  assert.ok(hrefs(footer.cseed).includes('/journal/'));
  assert.ok(!hrefs([...links, highlight, ...footer.programs]).includes('/journal/'));
  assert.ok(!hrefs(navigation(now).footer.cseed).includes('/journal/'));
});

test('every program is in the footer, and all but launchpad are in the nav', () => {
  const { links, footer } = navigation();
  const programs = ['/buildspace/', '/buildher/', '/launchpad/', '/saturdays/'];
  assert.deepEqual(
    footer.programs.map((link) => link.href),
    programs,
  );
  assert.deepEqual(
    links.map((link) => link.href),
    [...programs.filter((href) => href !== '/launchpad/'), '/about-us/', '/join/'],
  );
});

test('labels are lowercase except buildHER', () => {
  const { links, footer } = navigation(new Date(), { journal: true });
  for (const { label } of [...links, ...footer.programs, ...footer.cseed]) {
    if (label !== 'buildHER') assert.equal(label, label.toLowerCase());
  }
});
