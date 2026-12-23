// @ts-check
import { defineConfig } from 'astro/config';

/**
 * Pages for the dev server only; builds never contain them.
 * @type {import('astro').AstroIntegration}
 */
const devPages = {
  name: 'dev-pages',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command !== 'dev') return;
      injectRoute({
        pattern: '/dev/program-hero/[variant]',
        entrypoint: './src/dev/program-hero.astro',
      });
      injectRoute({
        pattern: '/dev/journal/[variant]',
        entrypoint: './src/dev/journal.astro',
      });
      injectRoute({
        pattern: '/dev/journal-entry/[variant]',
        entrypoint: './src/dev/journal-entry.astro',
      });
    },
  },
};

// https://docs.astro.build/en/reference/configuration-reference/
export default defineConfig({
  site: 'https://cseed.co',
  trailingSlash: 'always',
  // Fully static build; output lands in `dist/`.
  output: 'static',
  integrations: [devPages],
});
