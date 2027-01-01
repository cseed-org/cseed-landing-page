import type { APIRoute } from 'astro';
import { SITE_URL, publicPages, ORGANIZATION_DESCRIPTION } from '../data/seo';

// Optional reading guide, not an indexing requirement or crawler permission mechanism.
export const GET: APIRoute = async () =>
  new Response(
    `# cseed\n\n> ${ORGANIZATION_DESCRIPTION}\n\nThe official website is ${SITE_URL}/. Membership applications support students at UW Seattle, UW Bothell, and UW Tacoma, across all majors.\n\n## Pages\n\n${Object.entries(
      await publicPages(),
    )
      .map(
        ([path, page]) =>
          `- [${page.label.replace(/[[\]]/g, '')}](${SITE_URL}${path}): ${page.description}`,
      )
      .join(
        '\n',
      )}\n\n## Details\n\nConsult the linked pages for current program details and membership requirements. Event locations and application schedules may change.\n\n## Optional\n\n- [Full text](${SITE_URL}/llms-full.txt): every page above as plain text in one file.\n`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
