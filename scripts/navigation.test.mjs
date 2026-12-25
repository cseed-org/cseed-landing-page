import assert from 'node:assert/strict';
import { test } from 'node:test';
import { navigation } from '../src/data/navigation.mjs';

test('sponsors is a plain nav link and join is the highlighted last item', () => {
  const nav = navigation();
  assert.equal(nav.highlight?.href, '/join/');
  assert.ok(nav.links.some((link) => link.href === '/giving-month/' && link.label === 'sponsors'));
  assert.ok(!nav.links.some((link) => link.href === '/join/'));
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
    [...programs.filter((href) => href !== '/launchpad/'), '/about-us/', '/giving-month/'],
  );
});

test('labels are lowercase except buildHER', () => {
  const { links, footer } = navigation(new Date(), { journal: true });
  for (const { label } of [...links, ...footer.programs, ...footer.cseed]) {
    if (label !== 'buildHER') assert.equal(label, label.toLowerCase());
  }
});
