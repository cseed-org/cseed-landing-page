import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateMembership } from '../backend/src/appropriateness.js';
import { graduationTerms } from '../src/data/graduation.mjs';

const answers = {
  submission_id: '00000000-0000-4000-8000-000000000000',
  first_name: 'Synthetic',
  last_name: 'Test',
  uw_email: 'synthetic@uw.edu',
  major: 'Informatics',
  why: 'A synthetic answer.',
  code_of_conduct: true,
};

test('terms that have ended are not offered', () => {
  for (const [now, first] of [
    ['2026-03-20T12:00:00Z', 'Winter 2026'],
    ['2026-04-01T12:00:00Z', 'Spring 2026'],
    ['2026-07-01T12:00:00Z', 'Summer 2026'],
    ['2026-12-20T12:00:00Z', 'Autumn 2026'],
    ['2026-12-23T12:00:00Z', 'Winter 2027'],
  ])
    assert.equal(graduationTerms(new Date(now))[0], first, now);
});

test('the API accepts every offered term, even from a page built the day before', () => {
  for (let day = Date.UTC(2026, 0, 1); day < Date.UTC(2028, 0, 1); day += 864e5)
    for (const grad_year of graduationTerms(new Date(day)))
      for (const now of [day, day + 864e5])
        validateMembership({ ...answers, grad_year }, new Date(now));
});
