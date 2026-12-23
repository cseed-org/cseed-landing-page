import { TEAM } from '../community.ts';
import type { NotionPage, Property } from './notion.ts';
import type { JournalImage } from './markdown.ts';

/* Checks each Notion page and turns its properties into an entry. One bad entry is skipped
   with a warning; it never stops the build. */

export const TYPES = ['Opinion', 'Talk notes', 'Statement'] as const;
export type EntryType = (typeof TYPES)[number];

export interface JournalEntry {
  slug: string;
  title: string;
  type: EntryType;
  /** As typed in Notion. Often empty on statements. */
  topics: string[];
  summary: string;
  /** YYYY-MM-DD. */
  date: string;
  featured: boolean;
  author?: { name: string; role?: string; photo?: JournalImage };
  cover?: JournalImage;
  /** Talk notes only. */
  talk?: { speaker?: string; event?: string; date?: string; quote?: string };
  /** Statements only. They come from cseed, so they have no author. */
  signedBy?: string;
  /** Safe HTML from markdown.ts. */
  html: string;
}

/** An entry before its page content and images are fetched. */
export interface EntryDraft extends Omit<JournalEntry, 'cover' | 'html' | 'author'> {
  id: string;
  author?: { name: string; role?: string };
  coverUrl?: string;
  authorPhotoUrl?: string;
}

const tidy = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();

/** The text of a title, text, select, status or person property. */
function text(property?: Property): string {
  if (!property?.type) return '';
  const value = property[property.type];
  if (Array.isArray(value)) {
    return tidy(value.map((part) => part?.plain_text ?? part?.name ?? '').join(''));
  }
  return tidy(typeof value === 'string' ? value : (value?.name ?? ''));
}

/** The calendar day of a date property, as written in Notion. */
function day(property?: Property): string | undefined {
  const value = /^\d{4}-\d{2}-\d{2}/.exec(property?.date?.start ?? '')?.[0];
  if (!value) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : undefined;
}

function topics(property?: Property): string[] {
  const byKey = new Map<string, string>();
  for (const option of (property?.multi_select ?? []) as { name?: string }[]) {
    const name = tidy(option?.name ?? '');
    if (name && !byKey.has(name.toLowerCase())) byKey.set(name.toLowerCase(), name);
  }
  return [...byKey.values()];
}

function fileUrl(property?: Property): string | undefined {
  const file = property?.files?.[0];
  return file?.file?.url ?? file?.external?.url;
}

export function isPublished(page: NotionPage): boolean {
  return text(page.properties?.Status) === 'Published' && !page.in_trash && !page.is_archived;
}

export function readEntries(pages: NotionPage[], warn: (message: string) => void): EntryDraft[] {
  const drafts: { draft: EntryDraft; created: string }[] = [];
  // The query already asks for Published only. A draft must not depend on that alone.
  for (const page of pages.filter(isPublished)) {
    const p = page.properties;
    // The id opens the page in Notion, and unlike the title it says nothing in a public log.
    const skip = (reason: string) =>
      warn(`skipped an entry with ${reason}: https://www.notion.so/${page.id.replaceAll('-', '')}`);

    const title = text(Object.values(p).find((property) => property?.type === 'title'));
    const slug = text(p.Slug);
    const date = day(p['Published date']);
    const type = TYPES.find((name) => name.toLowerCase() === text(p.Type).toLowerCase());
    if (!title) skip('no title');
    else if (!slug) skip('no slug');
    else if (slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      skip('a slug that is not lowercase words joined by hyphens');
    } else if (!date) skip('no published date');
    else if (!type) skip(`a type that is not ${TYPES.join(', ')}`);
    else {
      const name = text(p.Author);
      const talk = { speaker: text(p.Speaker), event: text(p.Event), date: day(p['Event date']) };
      drafts.push({
        created: page.created_time ?? '',
        draft: {
          id: page.id,
          slug,
          title,
          type,
          date,
          topics: topics(p.Topics),
          summary: text(p.Summary),
          featured: p.Featured?.checkbox === true,
          author:
            name && type !== 'Statement'
              ? { name, role: text(p['Author role']) || undefined }
              : undefined,
          authorPhotoUrl: fileUrl(p['Author photo']),
          coverUrl: fileUrl(p.Cover),
          talk:
            type === 'Talk notes'
              ? {
                  speaker: talk.speaker || undefined,
                  event: talk.event || undefined,
                  date: talk.date,
                  quote: text(p.Quote) || undefined,
                }
              : undefined,
          signedBy:
            type === 'Statement' ? text(p['Signed by']) || 'The cseed officer team' : undefined,
        },
      });
    }
  }

  // Duplicating a page in Notion copies its slug. The older page keeps the address, so links
  // already shared never change what they open.
  const bySlug = new Map<string, EntryDraft>();
  for (const { draft } of drafts.sort((a, b) => (a.created < b.created ? -1 : 1))) {
    if (bySlug.has(draft.slug)) {
      warn(
        `skipped an entry with a slug another entry uses: https://www.notion.so/${draft.id.replaceAll('-', '')}`,
      );
    } else bySlug.set(draft.slug, draft);
  }
  return [...bySlug.values()].reverse().sort((a, b) => b.date.localeCompare(a.date));
}

/** The newest entry marked Featured, or else the newest entry. Expects newest first. */
export function featuredEntry<T extends { featured: boolean }>(entries: T[]): T | undefined {
  return entries.find((entry) => entry.featured) ?? entries[0];
}

const nameKey = (name: string) => tidy(name).toLowerCase();

/** The /about-us/ headshot of a team member with this name. */
export function teamPhoto(name: string): JournalImage | undefined {
  const member = TEAM.find((person) => nameKey(person.name) === nameKey(name));
  return member && { src: member.photo };
}
