import type { JournalEntry } from './entries.ts';

/* How entries are arranged and labelled on /journal/. Pictures and columns are drawn by
   src/components/journal/. */

type Labelled = Pick<JournalEntry, 'type' | 'topics'>;

/**
 * The lead, one story beside it, up to two headlines under it, a row of exactly three, then
 * the rest. The row is used only when three stories can fill it.
 */
export function arrange<T>(entries: T[], lead: T | undefined) {
  const [beside, ...rest] = entries.filter((entry) => entry !== lead);
  const row = rest.length >= 3 ? rest.splice(0, 3) : [];
  return { lead, beside, row, briefs: rest.splice(0, 2), earlier: rest };
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Whose name is on it. Statements are cseed's own. */
export const byline = ({ type, author }: Pick<JournalEntry, 'type' | 'author'>) =>
  type === 'Statement' ? 'cseed' : author?.name;

/** Every topic in use, A to Z, once each whatever its capitals. */
export function topicsInUse(entries: Labelled[]) {
  const found = new Map<string, string>();
  for (const topic of entries.flatMap((entry) => entry.topics)) {
    if (!found.has(topic.toLowerCase())) found.set(topic.toLowerCase(), capitalize(topic));
  }
  return [...found]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

/** Topics after a type read in lowercase ("Opinion, design"), except names such as "AI". */
export const topicText = (topics: string[]) =>
  topics
    .map((topic) => (/^\p{Lu}[^\p{Lu}]*$/u.test(topic) ? topic.toLowerCase() : topic))
    .join(', ');

/** "December 18, 2026". */
export const longDate = (iso: string) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** "Dec 18", with the year when `always` or when it isn't this year. */
export function shortDate(iso: string, { always = false, now = new Date() } = {}): string {
  const date = new Date(`${iso}T00:00:00Z`);
  const year = always || date.getUTCFullYear() !== now.getUTCFullYear();
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(date);
}
