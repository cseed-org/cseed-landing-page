/* The three Notion requests the journal makes at build time. Errors here are fixed messages:
   build logs must never contain the token, a remote response, or a signed file link. */

const API = 'https://api.notion.com/v1';
// From this version page content is Notion-flavored Markdown (v2). markdown.ts reads only that.
const NOTION_VERSION = '2026-12-01';
const ATTEMPTS = 5;
// Notion allows about 3 data source queries a second.
const SPACING_MS = 350;

/** The property names officers see in Notion (docs/journal.md). */
export const PROPERTIES = [
  'Slug',
  'Status',
  'Published date',
  'Type',
  'Topics',
  'Summary',
  'Author',
  'Author role',
  'Author photo',
  'Cover',
  'Featured',
  'Speaker',
  'Event',
  'Event date',
  'Quote',
  'Signed by',
] as const;
const REQUIRED = ['Slug', 'Status', 'Published date', 'Type'];

export type PropertyName = (typeof PROPERTIES)[number];
/** Notion's own shapes, read defensively in entries.ts. */
export type Property = { type?: string; [key: string]: any };
export interface NotionPage {
  id: string;
  created_time?: string;
  in_trash?: boolean;
  is_archived?: boolean;
  properties: Record<string, Property>;
}

export interface NotionOptions {
  token: string;
  dataSourceId: string;
  warn: (message: string) => void;
  /** Replaced in tests. */
  sleep?: (ms: number) => Promise<unknown>;
}

const failure = (reason: string) =>
  new Error(`Journal: ${reason}; retaining the previously deployed site.`);

export function notionClient({ token, dataSourceId, warn, sleep = wait }: NotionOptions) {
  let first = true;

  /** Returns null for a 404 when `optional`; every other failure throws. */
  async function request(path: string, body?: object, optional = false): Promise<any> {
    for (let attempt = 1; ; attempt++) {
      if (!first) await sleep(SPACING_MS);
      first = false;
      let response: Response | undefined;
      try {
        response = await fetch(API + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            'Notion-Version': NOTION_VERSION,
            ...(body ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body && JSON.stringify(body),
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
        });
        if (response.ok) return await response.json();
      } catch {
        // A network error, a timeout or a broken body: all worth another attempt.
        response = undefined;
      }
      const status = response?.status;
      if (status === 404 && optional) return null;
      const retry = !status || status === 429 || status >= 500;
      if (!retry || attempt === ATTEMPTS) {
        throw failure(status ? `Notion returned HTTP ${status}` : 'Notion could not be reached');
      }
      const asked = Number(response?.headers.get('Retry-After'));
      const seconds = asked > 0 ? Math.min(asked, 60) : 2 ** (attempt - 1);
      await sleep(seconds * 1000);
    }
  }

  return {
    async publishedPages(): Promise<NotionPage[]> {
      const source = await request(`/data_sources/${dataSourceId}`);
      const schema: Record<string, Property> = source?.properties ?? {};
      const missing = (names: readonly string[]) => names.filter((name) => !schema[name]);
      if (missing(REQUIRED).length) {
        throw failure(`the Notion database has no ${missing(REQUIRED).join(', ')} property`);
      }
      // Asking for a property that isn't in the database is an error, so leave those out.
      if (missing(PROPERTIES).length) {
        warn(`the Notion database has no ${missing(PROPERTIES).join(', ')} property.`);
      }
      const kind = schema.Status.type;
      if (kind !== 'status' && kind !== 'select') {
        throw failure('the Status property must be a status or a select');
      }
      const query = new URLSearchParams([
        ['filter_properties', 'title'],
        ...PROPERTIES.filter((name) => schema[name]).map((name) => ['filter_properties', name]),
      ]);

      const pages: NotionPage[] = [];
      let cursor: string | undefined;
      do {
        const result = await request(`/data_sources/${dataSourceId}/query?${query}`, {
          filter: { property: 'Status', [kind]: { equals: 'Published' } },
          sorts: [{ property: 'Published date', direction: 'descending' }],
          result_type: 'page',
          page_size: 100,
          ...(cursor ? { start_cursor: cursor } : {}),
        });
        if (!Array.isArray(result?.results) || result.request_status?.type === 'incomplete') {
          throw failure('Notion returned an incomplete list of entries');
        }
        pages.push(...result.results);
        const next = result.has_more ? result.next_cursor : undefined;
        if (result.has_more && (!next || next === cursor)) {
          throw failure('Notion returned an incomplete list of entries');
        }
        cursor = next;
      } while (cursor);
      return pages;
    },

    /** The page's content, or null when the page has just been removed. */
    async markdown(pageId: string): Promise<{ markdown: string; truncated: boolean } | null> {
      const page = await request(
        `/pages/${encodeURIComponent(pageId)}/markdown?markdown_version=v2`,
        undefined,
        true,
      );
      if (!page) return null;
      if (typeof page.markdown !== 'string') throw failure('Notion returned an invalid page');
      return { markdown: page.markdown, truncated: page.truncated === true };
    },
  };
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
