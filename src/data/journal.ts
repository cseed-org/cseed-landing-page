import {
  featuredEntry,
  readEntries,
  teamPhoto,
  type EntryDraft,
  type JournalEntry,
} from './journal/entries.ts';
import { COVER_WIDTHS, FACE_WIDTHS, imageStore } from './journal/images.ts';
import { renderMarkdown, type JournalImage } from './journal/markdown.ts';
import { notionClient, type NotionOptions } from './journal/notion.ts';
import { SAMPLE_ENTRIES, SAMPLE_IMAGES } from './journal/samples.ts';

export type { JournalEntry } from './journal/entries.ts';

/* The journal's entries, read from Notion while the site builds. Officers write in Notion
   (docs/journal.md); nothing here reaches the browser except the finished pages. */

export interface Journal {
  /** Newest first. */
  entries: JournalEntry[];
  /** The entry to feature; also in `entries`. */
  featured?: JournalEntry;
  /** True when these are the bundled samples rather than real entries. */
  samples?: boolean;
  /** Local images by file name, for src/pages/images/journal/[file].webp.ts. */
  files: Map<string, Uint8Array>;
}

export interface JournalConfig {
  token?: string;
  dataSourceId?: string;
  development?: boolean;
  /** Replaced in tests. */
  warn?: (message: string) => void;
  sleep?: NotionOptions['sleep'];
}

type AddImage = (url: string, what: string, widths?: number[]) => Promise<JournalImage | undefined>;

async function finish(
  { id: _id, coverUrl, authorPhotoUrl, author, ...draft }: EntryDraft,
  markdown: string,
  add: AddImage,
  warn: (message: string) => void,
): Promise<JournalEntry> {
  const about = (what: string) => `${what} in "${draft.slug}"`;
  // The first pass finds the images, the second puts their local copies in place.
  const urls = new Set<string>();
  renderMarkdown(markdown, {
    image: (url) => {
      urls.add(url);
      return undefined;
    },
  });
  const [cover, uploadedFace, ...inline] = await Promise.all([
    coverUrl ? add(coverUrl, about('the cover'), COVER_WIDTHS) : undefined,
    author && authorPhotoUrl && !teamPhoto(author.name)
      ? add(authorPhotoUrl, about('the author photo'), FACE_WIDTHS)
      : undefined,
    ...[...urls].map(async (url) => [url, await add(url, about('an image'))] as const),
  ]);
  const images = new Map(inline);
  return {
    ...draft,
    cover,
    author: author && { ...author, photo: teamPhoto(author.name) ?? uploadedFace },
    html: renderMarkdown(markdown, {
      image: (url) => images.get(url),
      warn: (message) => warn(`"${draft.slug}": ${message}`),
    }),
  };
}

export async function loadJournal({
  token,
  dataSourceId,
  development = false,
  warn = (message) => console.warn(`[journal] ${message}`),
  sleep,
}: JournalConfig): Promise<Journal> {
  if (!token && !dataSourceId) {
    if (!development) {
      warn(
        'NOT PUBLISHED: NOTION_TOKEN and NOTION_JOURNAL_DATA_SOURCE_ID are not set, so this build has no journal entries and no footer link.',
      );
      return { entries: [], files: new Map() };
    }
    const entries = await Promise.all(
      SAMPLE_ENTRIES.map(({ draft, markdown }) =>
        finish(draft, markdown, async (url) => SAMPLE_IMAGES[url], warn),
      ),
    );
    return { entries, featured: featuredEntry(entries), files: new Map(), samples: true };
  }
  if (!token || !dataSourceId) {
    throw new Error('Configure both NOTION_TOKEN and NOTION_JOURNAL_DATA_SOURCE_ID, or neither.');
  }
  if (!/^[0-9a-f]{32}$/i.test(dataSourceId.replaceAll('-', ''))) {
    throw new Error('NOTION_JOURNAL_DATA_SOURCE_ID is not a Notion data source id.');
  }

  const notion = notionClient({ token, dataSourceId, warn, sleep });
  const store = imageStore(warn);
  const entries: JournalEntry[] = [];
  for (const draft of readEntries(await notion.publishedPages(), warn)) {
    const page = await notion.markdown(draft.id);
    if (!page) {
      warn(`skipped "${draft.slug}": the page was removed during the build.`);
      continue;
    }
    if (page.truncated) {
      warn(`"${draft.slug}" is missing content that Notion could not return. Check the page.`);
    }
    try {
      // Straight after the content, while its image links are fresh.
      entries.push(await finish(draft, page.markdown, store.add, warn));
    } catch {
      warn(`skipped "${draft.slug}": its content could not be read.`);
    }
  }
  return { entries, featured: featuredEntry(entries), files: store.files };
}

let loading: Promise<Journal> | undefined;

/** The journal for this build. Every page shares one load. */
export function getJournal(): Promise<Journal> {
  loading ??= loadJournal({
    token: import.meta.env.NOTION_TOKEN,
    dataSourceId: import.meta.env.NOTION_JOURNAL_DATA_SOURCE_ID,
    development: import.meta.env.DEV,
  });
  return loading;
}
