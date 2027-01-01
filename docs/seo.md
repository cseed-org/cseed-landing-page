# Search and AI discovery

Canonical origin: `https://cseed.co`. All seven public pages use trailing slashes.

## Maintenance

- `src/data/seo.ts` owns titles, descriptions, routes, organization details, and social links. Add public pages here for the sitemap and `/llms.txt`.
- Journal entries come from Notion: `publicPages()` in the same file adds `/journal/` and each entry once there is at least one. Until then `/journal/` is `noindex` and stays out of the sitemap.
- Use `cseed` for the homepage title and `cseed | page name` elsewhere, including social titles. Keep descriptions unique and program links pointed at their pages.
- `src/components/core/SEO.astro` renders canonical, indexing, social, and JSON-LD metadata in initial HTML. Keep schema consistent with visible, verified content; omit unconfirmed claims and event details.
- Keep the 192px PNG favicon stable and crawlable alongside the SVG and ICO.
- Link previews (Open Graph and X cards) use a 1200x630 JPEG under 300 KB with its size, type, and alt text declared, the one format X, LinkedIn, Facebook, iMessage, Slack, Discord, and WhatsApp all render. `src/pages/images/social/[card].jpg.ts` cuts one per page at build time from the page's `card` photo in `src/data/seo.ts`, a journal entry's cover, or the community photograph. Check a changed card with each platform's preview tool, such as LinkedIn's Post Inspector and Facebook's Sharing Debugger, which also refresh their cached copy.
- `/sitemap.xml` uses canonical routes and each page's `images` list. Match images to visible content. Add `lastmod` only from reliable content-change dates, never deployment or filesystem timestamps.
- `/robots.txt` allows search, AI discovery, and user-requested fetches while blocking GPTBot and ClaudeBot training crawlers. Google-Extended remains allowed because it combines Gemini training and grounding. These directives are voluntary, not access controls.
- `/llms.txt` is an optional reading guide. `/llms-full.txt` is the full text of every page in it, journal entries included, rendered from the pages at build time by `src/lib/page-text.ts`; it leaves out navigation, footers, forms, `aria-hidden` decoration, and anything marked `data-llms-skip`, such as the member wall. Neither file nor structured data guarantees indexing, citations, or sitelinks.

## Launch checklist

1. Serve `cseed.co` over HTTPS and permanently redirect HTTP and alternate hosts to it, preserving paths and query strings.
2. In the `cseed.co` zone, open **Rules → Overview → Create rule → Redirect Rule**. Use the custom filter expression `(http.host eq "www.cseed.co") or (http.host eq "cseed.co" and not ssl)` and a **Dynamic** 301 URL redirect to `concat("https://cseed.co", http.request.uri.path)` with **Preserve query string** on. The expression excludes canonical HTTPS requests to avoid loops. Keep the `www` DNS record proxied so the rule runs. Workers static asset `_redirects` cannot handle domain-level sources.
   - The previous Squarespace site used `www.cseed.co` as its canonical host with different paths, and search results still list them. `public/_redirects` 301s those paths to their closest current pages; keep it until Search Console no longer reports them. Leave old URLs out of the sitemap.
3. Verify public pages and discovery files return 200, unknown paths return 404, and extensionless page URLs redirect to trailing-slash URLs. Test homepage and nested paths across HTTP/HTTPS and apex/`www`.
4. Verify ownership in Google Search Console with a **Domain** property (DNS verification covers apex and `www`) and in Bing Webmaster Tools. Submit `https://cseed.co/sitemap.xml`; inspect and request indexing for the homepage and program pages.
5. Check Cloudflare bot/WAF rules: robots.txt cannot bypass challenges. Use provider-published IP verification when adjusting crawler access.
6. Validate schema with Schema.org Validator and Google's Rich Results Test; check sharing previews. `public/_headers` sends `X-Robots-Tag: noindex` on `*.workers.dev` production and preview URLs without affecting `cseed.co`.
7. Add public contact details and Event schema only when confirmed and current.

## Validation

Run `npm run check` and `npm run build`; production builds require existing member-export credentials.

- Local: start `npm run dev`, then run `npm run check:seo`.
- Production: run `npm run check:seo -- https://cseed.co`, which also requires the HTTP, `www`, and `public/_redirects` redirects to return 301.

CI checks routes, metadata, JSON-LD, crawler responses, internal links/fragments, sitemap images, link-preview cards, `/llms-full.txt`, favicon dimensions, the legacy bundled-page error, and missing-page 404s without production credentials. Search Console live inspection is still needed to verify actual Google crawler access.

## September 2026 audit

All seven canonical pages returned 200 with static headings and canonical metadata; discovery files were accessible and unknown paths returned 404. HTTP and `www` still returned duplicate 200 pages, requiring the redirects above. Search results still listed the old site's `www` URLs, which returned 404 before `public/_redirects`. Old snippets reflect that stale indexing; confirm crawl dates and indexed HTML in Search Console. Recrawl requests do not guarantee timing, snippets, favicons, or sitelinks.

## References

- Google: [AI search](https://developers.google.com/search/docs/appearance/ai-features), [sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), [image sitemaps](https://developers.google.com/search/docs/crawling-indexing/sitemaps/image-sitemaps), [modification dates](https://developers.google.com/search/blog/2023/06/sitemaps-lastmod-ping), [structured data](https://developers.google.com/search/docs/appearance/structured-data/organization), [favicons](https://developers.google.com/search/docs/appearance/favicon-in-search), [sitelinks](https://developers.google.com/search/docs/appearance/sitelinks).
- Crawlers: [OpenAI](https://developers.openai.com/api/docs/bots), [Anthropic](https://support.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), [Google-Extended](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers#google-extended).
- Cloudflare: [Single Redirects](https://developers.cloudflare.com/rules/url-forwarding/single-redirects/settings/), [static asset redirect limitations](https://developers.cloudflare.com/workers/static-assets/redirects/).
- [Open Graph](https://ogp.me/) and [llms.txt proposal](https://llmstxt.org/).
