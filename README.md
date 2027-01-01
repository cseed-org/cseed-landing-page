# cseed — community website template

**A multi-page Astro site for communities, programs, and the people building them.**

The source behind [cseed.co](https://cseed.co), with reusable page layouts, shared design tokens, animated program pages, and a membership application backed by Cloudflare Workers and D1.

[Explore the site](https://cseed.co) · [Get started](#get-started) · [Customize](#make-it-yours) · [Project structure](#project-structure) · [License](#license-and-content-rights)

> **Template code: MIT. Website content: rights reserved.**
> You can reuse and adapt the code. Replace the website copy, photographs, logos, and branding before publishing your own site; these are excluded from the MIT license, including content embedded in source files. See [LICENSE](LICENSE) and [CONTENT-NOTICE.md](CONTENT-NOTICE.md).

## Inside the project

| Layer      | What is included                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------- |
| Frontend   | Astro 7, TypeScript, scoped CSS, and vanilla JavaScript interactions                                     |
| Design     | Shared typography, color, layout, and motion tokens; reusable navigation, footer, and section components |
| Pages      | Home, about, four program pages, membership application, code of conduct, and license pages              |
| Membership | Multi-step form, Turnstile verification, Cloudflare Worker API, D1 storage, and a names-only member wall |
| Discovery  | Page metadata, structured data, sitemap, crawler files, and SEO checks                                   |
| Hosting    | Static `dist/` output, Cloudflare configuration, and GitHub Actions checks                               |

### Pages

| Route               | What you will find                                           |
| ------------------- | ------------------------------------------------------------ |
| `/`                 | Photo hero, program collage, community section, and partners |
| `/about-us/`        | Photo wall, community stats, team, advisors, and alumni      |
| `/buildspace/`      | Cohort program, tracks, and projects                         |
| `/buildher/`        | Pond-themed program page, community, and mentorship          |
| `/launchpad/`       | buildHER's yearly six-week cohort                            |
| `/saturdays/`       | Weekly build sessions, schedule, and event calendar link     |
| `/join/`            | Membership application and member wall                       |
| `/join/confirm/`    | Where the link in a sign-up email lands (unlisted, noindex)  |
| `/journal/`         | Opinions, talk notes and statements, written in Notion       |
| `/code-of-conduct/` | Community expectations, also shown in the application        |
| `/mit-license/`     | The MIT license for the template code                        |
| `/content-notice/`  | Content and brand rights (all rights reserved)               |

The last three pages render their repository files at build time: `src/data/code-of-conduct.md`, [`LICENSE`](LICENSE), and [`CONTENT-NOTICE.md`](CONTENT-NOTICE.md). Edit the file and the page follows on the next build. Plain-text copies of the two license files are also served at `/license.txt` and `/content-notice.txt`, and the text of every page at `/llms-full.txt`.

## Get started

Use **Node.js 22.12.0 or newer** and npm. Clone this repository, or clone your own fork:

```bash
git clone https://github.com/cseed-org/cseed-landing-page.git
cd cseed-landing-page
npm ci
npm run dev
```

Open **http://localhost:4321**. You can explore the frontend without backend credentials; the member wall is empty in development when both export settings are unset.

To connect the application, copy [`.env.example`](.env.example) to `.env` and configure your own membership API and Turnstile widget. The two `PUBLIC_` values are included in browser code. The member export URL and token are build-only settings. Backend setup is documented in [backend/README.md](backend/README.md).

**Production builds require member export configuration.** As shipped, `/join/` and `/about-us/` fetch member names during `npm run build`, so both `MEMBER_NAMES_EXPORT_URL` and `MEMBER_NAMES_EXPORT_TOKEN` must be configured. For a standalone template without membership, remove or replace the member-name loading and its display in both `src/pages/join.astro` and `src/pages/about-us.astro`, and replace the join form before building.

**The journal is written in Notion.** `src/data/journal.ts` reads published entries at build time with `NOTION_TOKEN` and `NOTION_JOURNAL_DATA_SOURCE_ID`, both build-only:

| Variables set | Development and CI      | Production build                                                                |
| ------------- | ----------------------- | ------------------------------------------------------------------------------- |
| Neither       | Labelled sample entries | No entries, no footer link, and a warning in the build log                      |
| Only one      | Fails                   | Fails                                                                           |
| Both          | Real entries            | Real entries. If Notion can't be read the build fails and the old site stays up |

Images are downloaded and resized during the build. See [docs/journal.md](docs/journal.md) for writing entries and [backend/README.md](backend/README.md#journal) for the Notion setup.

### Commands

Run frontend commands from the repository root:

| Command                     | Purpose                                                             |
| --------------------------- | ------------------------------------------------------------------- |
| `npm run dev`               | Start the local development server                                  |
| `npm run check`             | Check Astro and TypeScript source                                   |
| `npm run build`             | Generate the static site in `dist/`                                 |
| `npm run preview`           | Preview the completed production build                              |
| `npm run test:journal`      | Test the Notion journal source (Node.js 22.18 or newer)             |
| `npm run test:journal-site` | Build the site from a fake Notion, then publish, edit and unpublish |
| `npm run check:seo`         | Verify the running site at `http://localhost:4321`                  |
| `npm run check:mobile`      | Check the running site's layout on phones and tablets               |
| `npm run check:tablet`      | Check iPads in Safari/WebKit and Chromium, including rotation       |
| `npm run check:desktop`     | Check the layout at 1024-1920px and after resizing                  |
| `npm run test:graduation`   | Check the join form's graduation dates against the API              |
| `npm run lint`              | Check formatting with Prettier                                      |
| `npm run format`            | Format the project with Prettier                                    |

For SEO and mobile checks, keep the development server running in another terminal. See [docs/seo.md](docs/seo.md) for the checks and deployment checklist.

#### Hero check

`npm run check:heroes` measures every page that uses `ProgramHero.astro`, plus a dev-only fixture at `/dev/program-hero/galaxy/` (also `pond`, `paper`, and `paper-short`), at five screen sizes. It also covers `/saturdays/` by day and by night, which has its own hero but must end at the same line. It fails if the heroes end more than 1px apart or if any copy leaves its hero.

#### Mobile check

`npm run check:mobile` opens every page in the three browser engines: WebKit (every iOS browser), Chromium (Android Chrome, Samsung Internet, and in-app browsers), and Firefox. It uses 11 phone sizes in portrait, 6 in landscape, 8 tablet sizes, and 6 desktop widths. Pages must use no zoom, no text under 14px, and buttons at least 44px tall, with no text clipped, overlapping, or scrolling sideways. `/saturdays/`, the one scaled page, must fill the screen exactly from the first paint. The member wall is filled with fictional names, none of which may break mid-word unless the word alone is wider than its column. It also renders with text 30% larger (Android's font size setting), with forced dark mode (Samsung Internet), and on a slow repeat visit.

Install the browsers once with `npx playwright install chromium webkit firefox`. The full run takes about 20 minutes; add `-- --quick` for a representative subset in about 3 minutes. Use `npm run check:desktop` for desktop widths only. Use `npm run check:tablet` to focus on iPads, including large iPads in both orientations, enlarged text, and rotation without reloading. Other options:

- `-- <origin>` checks another address, such as `https://cseed.co`.
- `-- --only about-us` limits the run to page views whose id contains the text.
- `-- --shots` keeps a screenshot of every view.

Failures are re-run one at a time before they count, because a busy machine can hold back the reveal-on-scroll animations. The report and screenshots of failures are written to a separate `.mobile-check/run-<timestamp>/` directory for each run.

The backend is a separate npm package. To run its tests:

```bash
cd backend
npm ci
npm test
```

## Project structure

```text
.
├── src/
│   ├── components/
│   │   ├── about/         Photo wall, team cards, advisors, and alumni
│   │   ├── core/          Typography, links, images, reveals, SEO, and wordmark
│   │   ├── navigation/    Shared navigation
│   │   ├── sections/      Hero, mission, and sponsor sections
│   │   ├── landing/       Program collage, community band, and shared footer
│   │   ├── buildspace/    Program track icons
│   │   ├── buildher/      Pond and lilypad visuals
│   │   └── join/          Form fields and blocks
│   ├── data/              Community data, metadata, member loader, and conduct text
│   ├── layouts/           Base document and shared page shell
│   ├── pages/             Page routes, sitemap, llms.txt, and license notices
│   └── styles/            Global styles and design tokens
├── public/                Photos, logos, icons, and other static assets
├── backend/               Membership Worker, D1 migrations, and tests
├── docs/                  SEO, journal and email-forwarding guides
├── scripts/               Site verification scripts
├── .github/workflows/     Frontend checks and membership API deployment
├── astro.config.mjs       Site URL and static build configuration
└── wrangler.jsonc         Static-site Cloudflare Worker configuration
```

## Make it yours

1. **Replace the content and identity.** Update copy in `src/pages/`, `src/components/`, and `src/data/`; replace photographs and brand assets in `public/`. Include team/member information, program details, the code of conduct, social links, and form options in your review. Embedded text and logos are also reserved content.
2. **Set your domain and metadata.** Update `astro.config.mjs`, `src/data/seo.ts`, and the default metadata in `src/layouts/BaseLayout.astro`. Replace favicons, sharing images, and web manifest details in `public/`; review crawler files and the SEO guide for cseed-specific values.
3. **Adjust the visual system.** Start with `src/styles/tokens/` for colors, typography, spacing, and motion. Then edit the shared components and individual page styles.
4. **Connect your own services.** Configure your API, Turnstile widget, D1 database, allowed origins, and deployment settings, or remove the membership integration if you do not need it.
5. **Update the footer and preserve the code license.** Use your own content copyright notice in `src/components/landing/Footer.astro`. Retain the MIT copyright and permission notice with reused code; a visible attribution footer is not required by MIT.

### People and photos on the about page

- **Team, advisors and alumni:** `src/data/community.ts`. The comment at the top explains how to add a photo, role, team, bio, or link. Anything left out is simply not shown. Advisors and alumni without a photo get a cseed sprout, drawn in `src/components/about/SproutPortrait.astro`.
- **Photo wall:** `src/data/photo-wall.ts` lists the two photos in each spot. Point an entry at any file in `public/images/`; the build makes the smaller copies visitors download.

### How layouts work

Pages use static Astro markup, scoped CSS, and small browser scripts for interactions such as reveals, tooltips, and the application form. There is no client-side UI framework.

Every page is normal responsive CSS inside `PageLayout.astro` (home uses `BaseLayout.astro` directly). Sizes come from the `clamp()` tokens in `src/styles/tokens/`, home, about, and the program pages share the sections, headings, and button in `src/components/program/`, and program pages start with `src/components/program/ProgramHero.astro`, which alone decides the hero's height and spacing. The links in the nav and footer, and the date giving month leaves the nav, are in `src/data/navigation.mjs`. Fonts are self-hosted from `src/assets/fonts/`.

A page with a dark, full-screen hero (home, buildspace, buildHER, saturdays) passes `heroTone`, the color of the hero's top edge, to its layout. On iPhones and iPads the page background takes that color until the nav turns to paper (on home, once 60% of the hero has scrolled by; on program pages, when the hero's end passes the nav), so Safari's bars blend into it. On phones these heroes also run on behind the bottom bar; launchpad's light hero doesn't (`src/styles/global.css`). If you change the hero's artwork, update the color. Playwright doesn't draw Safari's bars, so check on a real iPhone.

`/saturdays/` is the exception: it is a painted scene, drawn on a board 1280px wide (390px on phones and portrait tablets, 720px on landscape tablets) and zoomed to fill the screen. The board widths and the small inline script that sets the zoom before the first paint are both in `src/pages/saturdays.astro`. Its hero still ends where the other program heroes do.

Check both narrow and wide screens when changing section dimensions, and check phones and large iPads in both orientations.

## The sprout mascot

A small C-with-a-sprout character walks on the body text of most pages, says things that match what he is standing on, and chats when clicked. This section is the guide for anyone, human or AI, who changes the site: **if you change the copy, pages, programs or layout described below, update the mascot to match** (see [Keep it in sync](#keep-it-in-sync)).

### What he does

- Based on [little guy](https://github.com/mapuchuu/little-guy) (MIT), forked and heavily changed. The body is the C-sprout mascot from the brand kit: a chunky C with even round-ended limbs, ball hands and oval feet. The C turns with the way he walks.
- **Where he walks:** only real body paragraphs (`main p`, at least 60 characters and 220px wide). Never titles, eyebrows, labels, names, stats, buttons, links, forms, menus, captions, the about page's team cards or the footer. The hero is skipped, and he stays hidden until the visitor scrolls past it, then falls in from the top of the screen. He only stands where his head clears the line above, and skips tilted text such as polaroid captions.
- **Where he is off:** `/join/`, `/code-of-conduct/`, `/mit-license/`, `/content-notice/`, `/giving-month/`, the 404 page, and any page with `data-no-mascot-page` on an element. Also on phones and touch screens (`max-width: 760px` or `pointer: coarse`) and when the visitor asked for reduced motion.
- **Opt-out:** a "hide the sprout" button in the footer, shown only where he walks. The choice is kept in `localStorage` (`cseed-sprout-off`).
- **Faces:** seven, drawn from the mascot's own shapes and picked by what he is doing: happy, excited, scared, falling, angry, dizzy, sleepy. Click quickly and he gets angry, then forgives you.
- **Relevant comments:** while he walks he says something about the text, then the section heading, then the page he is on (the `CONTEXT` list). About 5 seconds after landing on a paragraph, then every 5 to 7 seconds on a new one, never repeating soon. No match, no comment.
- **Click counter:** clicking him counts. The shared count lives in D1 and shows as "N people have clicked on me!"; with no backend he counts that visitor's own clicks.

### Files

| File                                           | What                                                                                                                             |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/mascot/c-sprout-guy.js`                   | **The source. Edit this.** Behavior, faces, `CONTEXT` comments, page and device rules, the walkable-text filter.                 |
| `public/scripts/c-sprout-guy.min.js`           | Built from the source by `npm run build:sprout` (esbuild). Never edit it by hand. Runs before `npm run dev` and `npm run build`. |
| `scripts/build-sprout.mjs`                     | The build step.                                                                                                                  |
| `src/layouts/BaseLayout.astro`                 | Loads the script on every page with its options (`data-size`, `data-head-size`, `data-color`, `data-counter-url`).               |
| `public/images/c-sprout-head.svg`              | Fallback head picture (the closeup pose, transparent). The mood faces are built inside the script.                               |
| `src/components/landing/Footer.astro`          | The hide/show button (`data-sprout-toggle`).                                                                                     |
| `backend/src/sprout-clicks.js`                 | `GET`/`POST /api/sprout-clicks`: returns `{count}`, `POST` adds one. A single number, no IPs.                                    |
| `backend/migrations/0006_sprout_clicks.sql`    | The one-row `Sprout_clicks` table.                                                                                               |
| `backend/wrangler.jsonc`, `src/site-worker.js` | `CLICK_LIMITER` (30 counted clicks a minute per visitor) and the route the site Worker proxies, like `/api/membership`.          |

The brand kit (poses, colors, `source/mascot.js`) is a separate download. The rules from its README still hold when you redraw him: flat shapes, no outlines or gradients, even limb thickness, two leaves with the right one bigger, forest green `#14532D`, leaves `#23964A`, coral tongue `#FF7A6B`.

### Keep it in sync

He talks about cseed in his own voice, so his lines go stale when the site does. When you change any of these, update the matching part of `src/mascot/c-sprout-guy.js` and run `npm run build:sprout`:

| If you change                                                  | Update                                                                                                                                                               |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A program: name, length, season, audience, applications, dates | The matching entry in `CONTEXT` (buildspace, launchpad, buildHER, saturdays) and its regex                                                                           |
| A new program or page                                          | A new `CONTEXT` entry, and a `PAGE_CONTEXT` line for its path (the number is its index in `CONTEXT`)                                                                 |
| Saturdays time, place, schedule                                | The saturdays lines ("12 to 3 PM", Foundations in Capitol Hill, pizza at 1 PM)                                                                                       |
| Giving month goal, deadline or amount                          | The giving lines ($30,000 by March 31, 2027). The page itself has him off; the lines show up if he ever walks there                                                  |
| Membership steps, time to fill in, who may join                | The membership lines ("about 2 minutes", "open to all majors")                                                                                                       |
| The about page: stats, team cards, advisors, alumni            | The about lines ("300+ projects", the yellow corner that means a card flips, advisors and alumni at the bottom)                                                      |
| The events link or calendar                                    | The events lines                                                                                                                                                     |
| Class names or markup of labels, captions, stats, badges       | The `opts.accept` filter and the `.t-eyebrow` and class-name rules near it, so he doesn't walk on new non-paragraph text                                             |
| The top block of a page (hero)                                 | Nothing if it is the first child of `<main>` or has `data-hero`, and under 1.3 screens tall. If it can be taller, as on the about page, put `data-mascot-hero` on it |
| A page that should not have him (forms, legal, sensitive)      | Add it to `OFF_PAGES`, or put `data-no-mascot-page` on any element in the page                                                                                       |
| Fonts, colors or the mascot artwork                            | The `FACES` and `SPROUT`/`BODY` shapes, `data-color` in `BaseLayout.astro`, and the bubble font in `drawBubble` (Poppins today)                                      |
| The CSP in `src/site-worker.js`                                | He needs same-origin script (`script-src 'self'`), `connect-src 'self'` for the counter, and `img-src data:` for the faces                                           |

Comment lines are plain, lowercase, friendly and short, in cseed's voice. Only state facts that are on the site today. Prefer to say nothing over saying something that might be wrong.

### Working on him

- `npm run dev` rebuilds the minified script first. After editing the source, run `npm run build:sprout` (or restart dev) and reload.
- **Local counter:** run `npx wrangler d1 migrations apply DB --local` and `npx wrangler dev --local --port 8787` in `backend/`, put `ALLOWED_ORIGINS=http://localhost:4321` in `backend/.dev.vars`, and start the site with `PUBLIC_SPROUT_COUNTER_URL=http://127.0.0.1:8787/api/sprout-clicks`. Without it he counts that visitor's own clicks. Deploy the migration (`npm run deploy` in `backend/`) before the site that uses it.
- **Debugging:** `littleGuy.current` is the running guy in the browser console. `.state()` gives his mode, position and the element he is on; `.say("hi")`, `.set({energy: 1})` and `.faces` are handy.
- **Gotchas:** reveal-on-scroll text moves after it is measured, so the script re-measures on class, style, transition and animation changes. Tilted text and text inside transformed boxes is skipped. Changing the page's text size or fonts can shift where he stands; check it on a few pages.
- The script is excluded from Prettier (`.prettierignore`). The visitor-facing opt-out and the off-pages are part of the design; do not remove them to make him show up more.

## Deployment

After replacing the reserved content and configuring or removing the membership integration:

```bash
npm run check
npm run build
npm run preview
```

Upload the generated `dist/` directory to a static host. The included Cloudflare setup uses one Worker for static assets and a separate Worker with D1 for membership. The member wall is rendered at build time; the backend triggers a daily rebuild at 7 a.m. Pacific, including daylight saving changes.

For Cloudflare, follow [backend setup and deployment](backend/README.md#one-time-setup). Replace the cseed Worker names, database binding, domain/origin settings, and account-specific configuration with your own before enabling deployments. The included GitHub workflows check the frontend and deploy the membership API; the site itself uses Cloudflare Workers Builds.

## License and content rights

The template source code is available under the **[MIT License](LICENSE)**. You may use, modify, and distribute the code, including for commercial projects, subject to the license terms.

**Website copy, photographs, logos, and brand assets are excluded**, even when embedded in source files. Their respective owners retain their rights; the MIT license does not grant permission to reuse them. Third-party materials, including fonts and dependencies, remain subject to their own terms. See **[CONTENT-NOTICE.md](CONTENT-NOTICE.md)** for the scope and content locations.

The repository contains the cseed site content so its implementation can be inspected. A public repository is not permission to republish that content. Replace it with your own material or obtain permission from the relevant rights holder.
