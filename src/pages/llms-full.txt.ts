import type { APIRoute } from 'astro';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { SITE_URL, publicPages, ORGANIZATION_DESCRIPTION } from '../data/seo';
import { pageText } from '../lib/page-text';

type PageModule = {
  default: any;
  getStaticPaths?: () => Promise<{ params: Record<string, string>; props?: object }[]>;
};
const pageModules = import.meta.glob<PageModule>('./**/*.astro');

/** Every concrete page address, with the component, params, and props that render it. */
async function routeTable() {
  const table = new Map<string, { module: PageModule; params?: object; props?: object }>();
  for (const [file, load] of Object.entries(pageModules)) {
    const route = file
      .slice(1, -'.astro'.length)
      .replace(/(?:^|\/)index$/, '')
      .concat('/');
    const module = await load();
    if (!module.getStaticPaths) {
      table.set(route.replace(/^\/?/, '/'), { module });
      continue;
    }
    for (const { params, props } of await module.getStaticPaths()) {
      const path = route.replace(/\[(\w+)\]/g, (_, name) => params[name]);
      table.set(path, { module, params, props });
    }
  }
  return table;
}

// The full text of every public page in one file, for AI tools that read a site whole.
// Built from the rendered pages, so it follows the copy without a second source.
export const GET: APIRoute = async () => {
  const container = await AstroContainer.create();
  const routes = await routeTable();
  const sections: string[] = [];
  for (const [path, page] of Object.entries(await publicPages())) {
    const route = routes.get(path);
    if (!route) throw new Error(`llms-full.txt: no page renders ${path}`);
    const html = await container.renderToString(route.module.default, {
      request: new Request(new URL(path, SITE_URL)),
      params: route.params as Record<string, string>,
      props: route.props as Record<string, unknown>,
    });
    const label = page.label.replace(/[[\]]/g, '');
    sections.push(
      `# ${label}\n\nURL: ${SITE_URL}${path}\n\n> ${page.description}\n\n${pageText(html)}`,
    );
  }
  return new Response(
    `# cseed\n\n> ${ORGANIZATION_DESCRIPTION}\n\nThe full text of ${SITE_URL}/, one page per section. The short index is ${SITE_URL}/llms.txt. Event dates, locations, and application schedules may change; the linked pages are current.\n\n---\n\n${sections.join('\n\n---\n\n')}\n`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
};
