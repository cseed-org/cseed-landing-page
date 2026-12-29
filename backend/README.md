# Membership API

Cloudflare Worker + D1 behind the `/join/` form and member wall. Two Workers total:

| Worker                 | Config                       | What                                         | Deployed by                   |
| ---------------------- | ---------------------------- | -------------------------------------------- | ----------------------------- |
| `cseed-membership-api` | `backend/wrangler.jsonc`     | API + D1 + daily cron                        | GitHub Actions (push to main) |
| `cseed-site`           | `wrangler.jsonc` (repo root) | Static Astro site (`dist/` as static assets) | Cloudflare Workers Builds     |

- Browser → API `POST /api/membership` → D1 (`People`, `Membership_submissions`)
- Daily (7 a.m. Pacific, PST/PDT) → API calls site deploy hook → site build
  fetches names from `GET /internal/member-names` → deploy
- Independent packages. Frontend (repo root) and backend share no code/deps.

## Layout

```
backend/
├── blocked-names.js       Words kept out of email greetings and off the wall; see [Blocked names](#blocked-names)
├── src/
│   ├── index.js           Router, CORS/origin, rate limits, body cap, D1 writes, daily cron
│   ├── appropriateness.js Field validation (types, required, allowed values, lengths)
│   ├── cleaning.js        Unicode/whitespace normalization
│   ├── turnstile.js       Turnstile Siteverify
│   ├── email-check.js     Pending sign-ups: store, confirm, expire
│   ├── greeting.js        "Hey <name>," which names are usable, blocked words
│   ├── resend.js          The two sign-up emails, sent through Resend
│   ├── member-wall.js     Names-only export + daily rebuild
│   ├── notion-webhook.js  Rebuilds the site when a journal entry changes in Notion
│   ├── deploy-hook.js     Site deploy hook call, shared by the two above
│   ├── discord-bot.js     Member lookups and account links for the public Discord bot; see [Discord bot](#discord-bot)
│   ├── bearer.js          Constant-time check of an `Authorization: Bearer` secret
│   └── request-body.js    Reads a request body up to a size limit
├── migrations/            D1 schema (0001 membership, 0002 member wall, 0003 one member per address,
│                          0004 webhook setup, 0005 pending sign-ups, 0006 sprout clicks,
│                          0007 Discord accounts)
├── test/                  node:test, synthetic data, in-memory SQLite
└── wrangler.jsonc         API Worker config, D1 binding, rate limits, cron
```

## Config reference

Production forms submit to `/api/membership` on the site origin. The root
`wrangler.jsonc` binds `MEMBERSHIP_API` to `cseed-membership-api`; deploy the backend
before the site. The site Worker redirects `www.cseed.co` to `cseed.co` before
loading the form, keeping Turnstile on the canonical hostname. Both origins remain
in the API allowlist for already-open forms. `PUBLIC_MEMBERSHIP_API_URL` now only
overrides the endpoint in local Astro development; it is not needed in production.
Keep the Turnstile site key configured for `cseed.co` (and any development host).

**API Worker vars** (`backend/wrangler.jsonc` → `vars`)

| Name                  | Value                                                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ALLOWED_ORIGINS`     | Exact site origin(s), comma-separated, no trailing slash                                                                     |
| `SUBMISSIONS_ENABLED` | `"true"` to accept signups. Anything else = kill switch (503)                                                                |
| `EMAIL_CHECK_ENABLED` | `"true"` = confirm the address before adding a member. `"false"` = off. Anything else = 503. See [Email check](#email-check) |
| `EMAIL_FROM`          | Sender of the sign-up emails, on a domain verified in Resend                                                                 |

Also in `backend/wrangler.jsonc`: `database_id` (D1 UUID), rate limiters, daily cron
`0 14 * * *` and `0 15 * * *`. The handler checks the scheduled timestamp in
`America/Los_Angeles` and only dispatches at 7 a.m., automatically following PST/PDT.
This starts a build at 7 a.m.; updated names go live after the build and deployment finish.

**API Worker secrets** (`npx wrangler secret put <NAME>`, run in `backend/`)

| Name                            | What                                                                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `TURNSTILE_SECRET_KEY`          | Turnstile widget secret. Missing → all submissions fail                                                                                   |
| `MEMBER_NAMES_EXPORT_TOKEN`     | Random bearer secret for `/internal/member-names`                                                                                         |
| `SITE_DEPLOY_HOOK_URL`          | Site Worker deploy hook. Missing → member wall never updates                                                                              |
| `RESEND_API_KEY`                | Sending-only Resend key. Only used while the email check is on; missing then → all submissions fail                                       |
| `NOTION_WEBHOOK_TOKEN`          | Journal webhook verification token. See [Journal](#journal)                                                                               |
| `NOTION_TOKEN`                  | Journal Notion connection token, same as the site build's                                                                                 |
| `NOTION_JOURNAL_DATA_SOURCE_ID` | Journal data source ID, same as the site build's                                                                                          |
| `DISCORD_BOT_LOOKUP_TOKEN`      | Random bearer secret for the bot's member lookups. Missing → those routes don't exist. See [Discord bot](#discord-bot)                    |
| `DISCORD_BOT_LINK_TOKEN`        | Random bearer secret for storing members' Discord accounts. Missing → that route doesn't exist. See [Discord accounts](#discord-accounts) |

**Site build variables**: see [setup step D](#d-cloudflare-dashboard-site-build-variables).
**GitHub Actions secrets**: see [setup step C](#c-github-website-repo-settings--secrets-and-variables--actions).

Public settings may reach browser code. Never prefix secrets with `PUBLIC_`.

## One-time setup

**Where things live:** Cloudflare owns the DB (D1), both Workers, and all secrets.
Your PC stores nothing. It only runs `wrangler`, a CLI that sends commands to your
Cloudflare account. After setup, pushes to `main` deploy automatically. PC not needed.

| Step | Where                | What                                                |
| ---- | -------------------- | --------------------------------------------------- |
| A    | Cloudflare dashboard | API token, Turnstile widget, site Worker + hook     |
| B    | Your PC (`wrangler`) | Create DB + API Worker on Cloudflare, store secrets |
| C    | GitHub website       | Secrets for API auto-deploy                         |
| D    | Cloudflare dashboard | Site build variables, first build                   |

Before starting: root `wrangler.jsonc` must be on `main` (site Worker config).

### A. Cloudflare dashboard (dash.cloudflare.com)

1. Copy **Account ID** (account home → right sidebar) → needed in C
2. **API token**: My Profile → API Tokens → Create → Custom. Account permissions:
   Workers Scripts Edit, D1 Edit → needed in C
3. **Site Worker (Git-integrated, auto-pulls on push)**: Workers & Pages → **Create application**
   → **Import a repository** → Get started → GitHub → pick this repo.
   - Project name: `cseed-site` (must match `name` in root `wrangler.jsonc`)
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy` (default)
   - Root directory: `/` (default). No branch picker here: uses repo's default branch
   - Build variables: skip for now; added in D (values come from B)
   - Save and Deploy. First build fails until D done. Expected
   - After creation, Settings → Build → **Branch control**:
     - Production branch dropdown: confirm/select `main`
     - Uncheck **Enable Preview Builds** (previews need the same secrets)
   - Repo or `main` missing from lists → GitHub → org `cseed-org` Settings → GitHub Apps →
     Cloudflare Workers and Pages → grant access to this repo (needs org owner)
   - Note site URL: `https://cseed-site.<SUBDOMAIN>.workers.dev`, or add a custom domain
     (Settings → Domains & Routes). Used for Turnstile + `ALLOWED_ORIGINS`
4. **Deploy hook**: site Worker → Settings → Builds → Deploy Hooks. Name `member-wall`, branch
   `main` → Create. Copy URL (used in B). Treat as secret: anyone with it can trigger builds
5. **Turnstile**: Turnstile → Add widget, hostname = site domain (A3). Copy site key + secret key

If site has a CSP: allow `https://challenges.cloudflare.com` in `script-src` + `frame-src`.

### B. Your PC (one time, from `backend/`)

```bash
cd backend
npm ci
npx wrangler login                       # browser login, links CLI to your account
npx wrangler d1 create cseed-membership  # creates DB on Cloudflare, prints database_id
```

Edit `backend/wrangler.jsonc`: paste `database_id`, set `ALLOWED_ORIGINS` to site origin (A3).
Then:

```bash
npm run deploy   # runs migrations on the Cloudflare DB + creates API Worker; prints its URL
npx wrangler secret put TURNSTILE_SECRET_KEY       # paste Turnstile secret (A5)
npx wrangler secret put SITE_DEPLOY_HOOK_URL       # paste deploy hook URL (A4)
npx wrangler secret put MEMBER_NAMES_EXPORT_TOKEN  # paste new random value, keep a copy
```

Random value: `openssl rand -base64 32` (or any ≥32-byte random string).
Commit + push `backend/wrangler.jsonc`.

### C. GitHub website: repo Settings → Secrets and variables → Actions

| Name                    | Value |
| ----------------------- | ----- |
| `CLOUDFLARE_API_TOKEN`  | A2    |
| `CLOUDFLARE_ACCOUNT_ID` | A1    |

Used only to auto-deploy the API Worker + run migrations. Site builds need no GitHub secrets.

### D. Cloudflare dashboard: site build variables

Site Worker → Settings → Build → **Variables and secrets** (build-time, not runtime):

| Name                        | Type   | Value                                         |
| --------------------------- | ------ | --------------------------------------------- |
| `NODE_VERSION`              | text   | `22`                                          |
| `PUBLIC_TURNSTILE_SITE_KEY` | text   | A5 site key                                   |
| `MEMBER_NAMES_EXPORT_URL`   | secret | API Worker URL (B) + `/internal/member-names` |
| `MEMBER_NAMES_EXPORT_TOKEN` | secret | same random value as B                        |

Then Deployments → retry latest build (or push to `main`). Site live.

**After setup:** push to `main` → API redeploys via GitHub Actions, site rebuilds via Workers
Builds. Member wall rebuilds every day at 7 a.m. Pacific, even without new signups. New migrations run on
Cloudflare's DB via GitHub Actions, not your PC.

Staging: use separate Turnstile widget, Workers, and D1 DB. Never test against production DB.

## Local dev

Backend (`backend/`):

```bash
npm test              # synthetic data, in-memory SQLite
npm run deploy:check  # bundle check, no deploy
```

Frontend (repo root): copy `.env.example` → `.env`, fill both `PUBLIC_` values. Leave
`MEMBER_NAMES_EXPORT_*` unset → empty wall in dev (production builds fail without them).
`TURNSTILE_SECRET_KEY` never goes in `.env`.

No real member data in local emulators, fixtures, logs, or screenshots.

## Deploy pipeline

| What                          | Trigger                                        | Does                                                |
| ----------------------------- | ---------------------------------------------- | --------------------------------------------------- |
| Workers Builds: `cseed-site`  | push to `main`; deploy hook (daily); dashboard | `npm run build` (fetches names) → `wrangler deploy` |
| GitHub: Deploy membership API | push to `main` touching `backend/**`; manual   | `npm ci` → `npm test` → migrate remote D1 → deploy  |
| GitHub: Check frontend        | push to `main` touching frontend; PRs; manual  | `npm run check` only, no deploy                     |

One site build per push, plus a scheduled build each day for the member wall. Missing build variables fail
the build; last good deploy stays live. After changing a build variable, retry latest build.

## Email check

On as shipped. Nobody becomes a member, reaches the wall or claims an address until they open a link
sent to it and press the button on `/join/confirm/`.

1. The form is checked as usual (origin, limits, Turnstile, fields), then saved in `Pending_signups`
   with the SHA-256 of a random token. The token itself exists only in the email.
2. The API replies `202` and only then calls Resend. An address that is already a member's gets a
   "you're already a member" email instead. Reply and timing are the same for both, also at the
   daily limit and when Resend fails, so **a failed email shows only in the logs**.
3. The button posts the token to `POST /api/membership/confirm`. One D1 batch creates the member and
   deletes the pending row. Opening the page does nothing by itself, because mail scanners open links.
4. The reply carries the new member's wall name, once. The page hands it to `/join/` through
   `sessionStorage`, which shows the welcome with their name highlighted on the wall. Only their own
   browser shows it until the next daily update. There is no name in the reply when it is
   [blocked](#blocked-names) or when someone else claimed the address first; those people get a
   welcome that doesn't mention the wall.

- Both emails greet by name: a new person by the submitted `preferred_name`, else `first_name`; a member
  by the name on their own record, never the submitted one. Only letters, single spaces, hyphens and
  apostrophes, at most 30 characters; anything else becomes "Hey there,". Nothing else submitted goes in
  either email, because people can enter someone else's address.
- Links work once, for 24 hours. A new request for an address replaces its previous link.
- Each address gets at most 3 emails per 24 hours (case and `+tag` ignored). Emails go to the address
  without its `+tag`. Emails Resend refused (4xx) don't count.
- Only the emailed address is confirmed: `uw_email`, or `cs_email` when that is the only one. A second
  address stays in `payload_json`; it is not claimed and not copied to `People.cs_email`.
- `person_id` is generated on confirming, not taken from the browser's `submission_id`.
- The daily cron deletes expired rows at both of its runs, so an unconfirmed sign-up is kept for
  about 48 hours at most. Resend keeps a copy of each email it sent for 30 days.

### Blocked names

`blocked-names.js` lists words that never appear in an email greeting or on the members wall. It is
checked against the name we would show: the preferred name (else the first name), plus the last name
on the wall. If that contains a listed word:

- Emails say "Hey there," instead of the name. (They never use the last name.)
- The full name is left off the wall. After confirming, they are welcomed without being told why.
- They are still a member, and their record keeps the name they entered. If a word is taken off the
  list, the name appears at the next wall update.

Only whole words count, so a longer name that happens to contain one is fine. The list also applies to
people who joined before a word was added. To add a word:

1. Open [`backend/blocked-names.js`](https://github.com/cseed-org/cseed-landing-page/blob/main/backend/blocked-names.js)
   on GitHub and press the pencil.
2. Add the word on its own line, letters only. Leave out words that are also real names.
3. Press **Commit changes** and open a pull request.
4. Merge it when the `check` job passes. If it fails, the error names the line to fix.
5. A name already on the wall disappears at the next daily update.

### Turning it on

How it was set up for `mail.cseed.co`, and what to repeat for a new domain or Resend account.

1. **Resend account** for the club (resend.com). The free plan sends 100 emails a day and 3,000 a
   month for the whole account; past that, emails silently stop until the next day. Use a paid plan
   (no daily limit) before a fair or other sign-up push. All plans allow 10 requests a second.
2. **Domain**: Resend → Domains → Add `mail.cseed.co`. Use a subdomain, never `cseed.co`, so
   `questions@cseed.co` mail is unaffected. Leave open and click tracking off (the default) and
   Receiving off.
3. **DNS**: in Cloudflare → `cseed.co` → DNS, add exactly the records Resend lists: a DKIM `TXT` on
   `resend._domainkey.mail` and a `CNAME` on `send.mail` to `send.forge.rmta.net`. Don't change
   existing records. Wait until Resend shows the domain as verified (up to 72 hours).
4. **API key**: Resend → API Keys → Create. Permission **Sending access**, domain `mail.cseed.co` only.
5. In `backend/`: `npx wrangler secret put RESEND_API_KEY` and paste the key. Never commit it.
6. Check that the site with `/join/confirm/` is live and that migration `0005` has run (both happen
   when this code reaches `main`).
7. In a pull request, check `EMAIL_FROM` in `wrangler.jsonc` and set `EMAIL_CHECK_ENABLED` to
   `"true"`. Merging it deploys. A value changed in the dashboard is lost at the next deploy.
8. Sign up once with your own address, confirm, then check the Worker logs for `signup_email_`.

### Turning it off

In a pull request, set `EMAIL_CHECK_ENABLED` back to `"false"` and change the "shipped configuration"
test in `test/membership.test.js` to expect that; the deploy stops if a test fails. Merging deploys.
New sign-ups are members at once again. Links already sent stop working (the page offers the form
again), and their rows are deleted when they expire. Turned back on sooner, those links work again.
Members are never affected.

## Member wall flow

1. Signup saved in D1. No membership records are written to GitHub.
2. Daily at 7 a.m. Pacific, the API POSTs the site deploy hook (empty body, no member data).
3. An accepted hook means a build was requested, not that deployment succeeded. A new
   request is made every day, so failed builds get another attempt the next morning.
4. Every site build calls `/internal/member-names` and escapes names into static HTML
   (`src/data/member-names.mjs`), including builds triggered by code pushes or the dashboard.
5. `wrangler deploy` publishes `dist/`. A failed build leaves the previous site live;
   retry from the dashboard for an earlier recovery.

The existing `Member_wall_sync` table and triggers remain for schema compatibility;
its counters no longer gate the daily rebuild.

Display name = `preferred_name` (else `first_name`) + `last_name`, normalized, deduped, sorted.
Names with a [blocked word](#blocked-names) are left out. Count shown = unique names. New members see
their own name right after confirming (browser-side only); everyone else after next daily build. Code
pushes to `main` also rebuild → include new names.

## Journal

Journal entries are pages in a Notion database. The site build reads the published ones
(`src/data/journal.ts`), and `POST /internal/notion-webhook` rebuilds the site when one changes.
Without the webhook, changes still go live with the daily 7 a.m. rebuild. The guide for the
officers who write entries is [docs/journal.md](../docs/journal.md); its "Set up Notion" section has
steps 1 to 5 below click by click.

### Set up

Do these in order. Until step 4 is done, production builds have no journal entries and no
footer link, and say so in the build log.

1. **Database.** In Notion, create a database with these properties, spelled exactly like this:

   | Property                                           | Type                                                |
   | -------------------------------------------------- | --------------------------------------------------- |
   | Title                                              | Title (any name works)                              |
   | Status                                             | Status or Select: `Draft`, `In review`, `Published` |
   | Type                                               | Select: `Opinion`, `Talk notes`, `Statement`        |
   | Topics                                             | Multi-select                                        |
   | Slug, Summary, Author, Author role, Speaker, Event | Text                                                |
   | Quote, Signed by                                   | Text                                                |
   | Published date, Event date                         | Date                                                |
   | Author photo, Cover                                | Files & media                                       |
   | Featured                                           | Checkbox                                            |

   Slug, Status, Type and Published date must exist or the build fails. The others can be missing;
   the build log lists them.

2. **Connection.** In the [Notion developer portal](https://app.notion.com/developers/connections)
   a workspace owner creates a connection with the **API token** method. On **Configuration**, leave
   only the **Read content** capability on and copy the token. On **Content access**, give it the
   journal database and nothing else.
3. **Data source ID.** In the database's settings choose **Manage data sources** → **⋯** →
   **Copy data source ID**. It is not the ID in the database's own URL.
4. **Site build.** In Cloudflare, `cseed-site` → Settings → Build → **Variables and secrets**, add
   both of these together (only one set fails the build), then retry the latest build:

   | Name                            | Type   | Value  |
   | ------------------------------- | ------ | ------ |
   | `NOTION_TOKEN`                  | secret | step 2 |
   | `NOTION_JOURNAL_DATA_SOURCE_ID` | secret | step 3 |

5. **API Worker secrets**, from `backend/`. `SITE_DEPLOY_HOOK_URL` must be set already:

   ```bash
   npx wrangler secret put NOTION_TOKEN                   # step 2
   npx wrangler secret put NOTION_JOURNAL_DATA_SOURCE_ID  # step 3
   ```

6. **Webhook.** In the connection's **Webhooks** tab click **+ Create a subscription**:
   - URL: `https://cseed-membership-api.<SUBDOMAIN>.workers.dev/internal/notion-webhook`
   - API version: `2026-12-01`
   - Events: `page.properties_updated`, `page.content_updated`, `page.deleted`, `page.undeleted`
7. **Verification token.** Notion sends a one-time token to that URL. The Worker keeps it in D1,
   where only the Cloudflare account can read it, and never logs it. Read and erase it in one go:

   ```bash
   npx wrangler d1 execute DB --remote --command "DELETE FROM Notion_webhook_setup RETURNING verification_token"
   ```

   Paste it in Notion under **Verify** and click **Verify subscription**. Only once Notion accepts it, store it:

   ```bash
   npx wrangler secret put NOTION_WEBHOOK_TOKEN
   ```

   Verify first, because anyone can send a request to that URL before the secret exists. A made-up
   token gets no further than Notion refusing it. If there is no row, or Notion refuses the token,
   use **Resend token** and read it again.

8. **Test.** Change the Summary of a `Published` entry. Within a few minutes the Worker logs
   `journal_build_accepted` and `cseed-site` starts a build.

To replace the webhook, run `npx wrangler secret delete NOTION_WEBHOOK_TOKEN`, delete the
subscription in Notion, and repeat steps 6 and 7. While the secret is set, new tokens are refused.
To replace a leaked `NOTION_TOKEN`, refresh it in Notion and update it in both places.

### What rebuilds the site

| Event                                              | Rebuilds                          |
| -------------------------------------------------- | --------------------------------- |
| Status changes, on any entry                       | Yes. It may publish or unpublish  |
| A `Published` entry is edited, deleted or restored | Yes                               |
| A draft is edited, deleted or restored             | No                                |
| An entry is moved out of the database              | No. The next rebuild takes it off |
| Anything outside the journal data source           | No                                |

Notion groups edits made within about a minute into one event.

## Discord bot

The public Discord server's bot ([public-server-bot](https://github.com/cseed-org/public-server-bot))
checks membership through four lookup routes under `/internal/discord-bot/`. A fifth, with its own
secret, [stores Discord accounts](#discord-accounts). The bot has no access to D1. The lookups
tell it only which member an address belongs to, which members still exist, a display name, and which
member a Discord account it asks about was stored for.
They never return addresses, majors, demographics or anything else. See
[the API](#post-internaldiscord-bot).

- **Turn on or rotate**, from `backend/`. Use a new random value (`openssl rand -base64 32`), never one
  used for another secret, and give the bot the same value:

  ```bash
  npx wrangler secret put DISCORD_BOT_LOOKUP_TOKEN
  ```

  The old value stops working at once. Until the bot has the new one it gets 401s and nobody can verify.

- **If it leaks**, rotate it. Someone holding it could look up members' names by school address, one at a
  time, or by Discord account, also in lists, at the rate limit. They could not change anything.
- **Turn off**: `npx wrangler secret delete DISCORD_BOT_LOOKUP_TOKEN`. The routes return 404 at once.
- **Remove for good**: delete both secrets, then `src/discord-bot.js`, its two lines in `src/index.js`, its
  test file (also named in `.github/workflows/frontend-check.yml`), and `DISCORD_BOT_LIMITER` in
  `wrangler.jsonc`. In the database, only the [Discord accounts](#discord-accounts) are left.

**Before setting the secret**, know this limit: an address belongs to the member who used it first, and
older sign-ups never had to prove it was theirs. If someone entered another person's address, that
person verifies in Discord as whoever entered it, and is offered that name as a nickname. An officer
should run these two checks, which only read and show no names or addresses, and look into each member
they list:

```bash
# Rows that repeated an earlier member's address
npx wrangler d1 execute DB --remote --command "SELECT person_id, duplicate_of, join_date FROM People WHERE duplicate_of IS NOT NULL"
# Members who own more than one address
npx wrangler d1 execute DB --remote --command "SELECT person_id FROM Member_identities GROUP BY person_id HAVING count(*) > 1"
```

Neither can find a single mistyped address on an old sign-up. Someone affected by one needs an officer.

### Discord accounts

The bot sends the Discord ID and username of each verified member to `links`, which keeps them in
`Member_discord` for the officer dashboard. The route is off until its secret is set. Use a new random
value (`openssl rand -base64 32`), never the lookup secret's: with the same value, either one could both
read and write. Give the bot the same value:

```bash
npx wrangler secret put DISCORD_BOT_LINK_TOKEN
```

- **Reading back**: with the lookup secret, `account-members` returns the stored member of the accounts
  the bot asks about. The bot has no backup and uses this after losing its database.
- **The bot never takes an account off.** It stays when the person leaves Discord or the bot deletes its
  own data. It goes when officers remove the member in the dashboard, or by hand, as below.
- **A new account replaces the member's old one**, in the same transaction. An account the member
  already has replaces nothing.
- **Merged members** can have two accounts, because the dashboard moves the other record's account to
  the member who stays. The bot's regular resends keep both, so they don't get in the way of undoing the
  merge. If the member then verifies with a new account, it replaces both. The dashboard can refuse to
  undo a merge once a row it moved has been changed or deleted. Verifying again with one of the two
  accounts keeps both.
- **If the secret leaks**, rotate it. Someone holding it could put wrong accounts on members whose
  member ID they know, replacing the right ones. With one such member ID they could also take an account
  away from any other member, by sending its Discord ID, which is not secret. They could not read
  anything or learn who is a member.
  The lookup secret doesn't open this route, and this one doesn't open the lookups.
- **Turn off**: `npx wrangler secret delete DISCORD_BOT_LINK_TOKEN`. Writing stops at once and the
  lookups go on. To remove the data too, run `DELETE FROM Member_discord` and leave the empty table.

**To take off only the Discord account** when someone asks, and keep the membership:

1. An officer runs `/roles-forget` for them in Discord. Otherwise the bot sends the account again
   within 6 hours.
2. Then delete the one row, from `backend/`:

   ```bash
   npx wrangler d1 execute DB --remote --command "DELETE FROM Member_discord WHERE discord_id = '<Discord ID>' RETURNING person_id"
   ```

   It shows the member ID the account belonged to. No result means that nothing was deleted: check the
   ID. The dashboard follows at its next daily copy, or when an officer syncs.

3. The person must not verify again, or the account comes back.

If the account came to this member through a merge in the last 30 days, the dashboard then refuses to undo
that merge. Undo it first if it was wrong. Deleting the account the member already had before the merge
doesn't stop the undo.

## API

### `POST /internal/discord-bot/*`

Called by the Discord bot only. `Authorization: Bearer <DISCORD_BOT_LOOKUP_TOKEN>`, or
`<DISCORD_BOT_LINK_TOKEN>` for `links`, compared in constant time. No CORS, and the site
Worker does not proxy these routes. JSON only, ≤16 KiB; addresses go in the body so they never appear
in a URL.

| Route             | Body                                                                               | Reply                                                                                                                                                                                                                                                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `member-id`       | `{ "email": "..." }`                                                               | `{ "memberId": "..." }`, the member who owns the address (case and `+tag` ignored). `null` when nobody does, or when sign-up would refuse the address. Email the code to the address in lowercase without its `+tag`, never to the text as typed                                                                       |
| `members-present` | `{ "memberIds": ["...", ...] }`                                                    | `{ "memberIds": [...], "totalMembers": 123 }`: the IDs still in `People`, in any order, and the number of rows in `People`. Both include duplicate rows. At most 100 IDs; an empty list is fine. An unexpectedly low total means a fault, not that people left                                                         |
| `member-name`     | `{ "memberId": "..." }`                                                            | `{ "name": "..." }`, as on the member wall. `null` for an unknown ID, a duplicate row or a [blocked name](#blocked-names)                                                                                                                                                                                              |
| `links`           | `{ "links": [{ "memberId": "...", "discordId": "...", "username": "..." }, ...] }` | `{ "ok": true }`, also when members are unknown (they are skipped). 1 to 50 entries, each member and account once. `discordId` is a string of 17 to 20 digits; `username` has 1 to 32 characters, none of them control characters. One bad entry refuses the whole request                                             |
| `account-members` | `{ "discordIds": ["...", ...] }`                                                   | `{ "links": [{ "discordId": "...", "memberId": "..." }, ...] }`, in any order, only for accounts that were asked about and are stored. Left out: accounts of a member who has more than one. A duplicate row is returned under its own ID, as in `member-id`. 1 to 100 different IDs, each a string of 17 to 20 digits |

| Status | When                                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------- |
| 400    | Bad JSON, a missing or wrongly typed field, over 100 IDs, an ID over 128 characters, or invalid `links` or `discordIds` |
| 401    | Missing or wrong secret                                                                                                 |
| 404    | The route's secret not set, or unknown route                                                                            |
| 405    | Not POST                                                                                                                |
| 413    | Body over 16 KiB                                                                                                        |
| 415    | Not `application/json`                                                                                                  |
| 429    | Over 30 requests a minute to one route (`Retry-After: 60`)                                                              |
| 503    | D1 or the rate limiter failed or is missing                                                                             |

### `POST /internal/notion-webhook`

Called by Notion only. No CORS. `X-Notion-Signature` must be `sha256=` and the hex HMAC-SHA256 of
the raw body, keyed by `NOTION_WEBHOOK_TOKEN`; it is compared in constant time.

| Status | When                                                                                  |
| ------ | ------------------------------------------------------------------------------------- |
| 200    | `{ "ok": true, "rebuild": true }`, or `false` when the event does not affect the site |
| 400    | Bad JSON                                                                              |
| 401    | Missing or wrong signature                                                            |
| 405    | Not POST                                                                              |
| 413    | Body over 256 KiB                                                                     |
| 429    | Too many setup requests                                                               |
| 503    | Not configured, or Notion or the deploy hook failed. Notion retries for about a day   |

### `POST /api/membership`

JSON only, ≤16 KiB, `Origin` must be in `ALLOWED_ORIGINS`.

| Field                     | Req | Notes                                                                                            |
| ------------------------- | --- | ------------------------------------------------------------------------------------------------ |
| `submission_id`           | ✓   | UUID v4 from browser. Also `person_id`. Retry with same ID = no-op                               |
| `first_name`, `last_name` | ✓   | ≤100                                                                                             |
| `major`                   | ✓   | ≤160, custom allowed                                                                             |
| `grad_year`               | ✓   | `Winter\|Spring\|Summer\|Autumn YYYY`, current UTC year to +5                                    |
| `why`                     | ✓   | ≤1000                                                                                            |
| `code_of_conduct`         | ✓   | must be `true`                                                                                   |
| `turnstile_token`         | ✓   | fresh per request (single-use)                                                                   |
| `cs_email` / `uw_email`   | ✓   | CSE majors → `cs_email` (`@cs.washington.edu`), others → `uw_email` (`@uw.edu`). Other one empty |
| `preferred_name`          |     | ≤100                                                                                             |
| `pronouns`                |     | ≤80                                                                                              |
| `demographics`            |     | ≤160                                                                                             |
| `campus`                  |     | `Seattle`, `Bothell`, `Tacoma`                                                                   |
| `heard_about`             |     | array of listed choices                                                                          |
| `heard_other`             |     | ≤200, required iff `other...` selected                                                           |
| `more`                    |     | ≤3000, line breaks kept                                                                          |
| `photo_consent`           |     | boolean                                                                                          |
| `website`                 |     | honeypot, must be empty                                                                          |

Unknown fields (incl. `personal_email`, officer flag) → reject whole request.
CSE majors: Computer Science, Computer Engineering, Electrical Engineering, Intended CSE.

| Status | When                                                                             |
| ------ | -------------------------------------------------------------------------------- |
| 201    | `{ "ok": true }` saved, or the address is already a member                       |
| 202    | Email check on: `{ "ok": true, "confirmation_required": true }`, always the same |
| 204    | CORS preflight                                                                   |
| 400    | validation / bad JSON                                                            |
| 403    | origin not allowed, no client IP, Turnstile failed                               |
| 404    | unknown route                                                                    |
| 405    | not POST                                                                         |
| 413    | body >16 KiB                                                                     |
| 415    | not `application/json`                                                           |
| 429    | rate limited (`Retry-After: 60`)                                                 |
| 503    | `SUBMISSIONS_ENABLED` off, missing config, D1/Turnstile down                     |

### `POST /api/membership/confirm`

Only while the email check is on (otherwise 404). `{ "token": "..." }`, with the same origin, body and
rate limit rules as above (counted separately). `201` `{ "ok": true, "name": "..." }` when the address
is now a member's. `name` is formatted as on the wall, and `null` when the name is blocked or the
address already belonged to a member. `400` with one message for a wrong, expired, replaced or used link.

### `GET /internal/member-names`

`Authorization: Bearer <MEMBER_NAMES_EXPORT_TOKEN>`. No CORS (build server only).
Returns `{ "names": [...] }` — SQL reads the name columns only; blocked names are left out. 401 bad token, 503 unconfigured/DB error.

## Schema

| Table                          | Purpose                                                                                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `People`                       | One row per member. Form fields + `join_date`, `agreed_to_membership_agreement`, `has_been_cseed_officer` (0/1, admin-only), `personal_email` (unused by form) |
| `Membership_submissions`       | Cleaned full answers as `payload_json`, linked to `People`. No raw body/token/honeypot                                                                         |
| `Graduation_email_submissions` | For future grad follow-up form (not implemented). History per person                                                                                           |
| `Member_wall_sync`             | Singleton `revision` / `dispatched_revision` counters. No member data                                                                                          |
| `Notion_webhook_setup`         | At most one row: the journal webhook's token during setup. Normally empty                                                                                      |
| `Pending_signups`              | Unconfirmed sign-ups, one per address: token hash, cleaned answers, created and expiry times. Not members                                                      |
| `Signup_emails`                | Address and time of each sign-up email in the last day, for the 3-a-day limit                                                                                  |
| `Member_identities`            | One row per school address (lowercase, `+tag` removed) → `person_id`. Primary key = one member per address                                                     |
| `Member_discord`               | Discord ID → `person_id` and username, written by the Discord bot. An account has one member; a merged member can have two accounts                            |

- Both signup inserts in one atomic D1 batch. Timestamps server UTC.
- DB triggers enforce `uw_email` → `@uw.edu`, `cs_email` → `@cs.washington.edu` on insert/update.
- One member per school address. A sign-up whose address (case and `+tag` ignored) already belongs to a
  member gets the same `201` and writes nothing, so the API never reveals who has joined.
- `People.duplicate_of`: set by migration 0003 on rows that repeated an earlier member's address. They stay
  in the database for officers to reconcile and are left off the member wall. List them with
  `wrangler d1 execute DB --remote --command "SELECT person_id, duplicate_of, join_date FROM People WHERE duplicate_of IS NOT NULL"`.
- `grad_year` options are baked into static frontend → rebuild each year.

## Validation & abuse controls

- Rate limits: 5/min per IP, 100/min per Cloudflare location (approximate). Tune for shared campus IPs
- Discord bot requests: 30/min per route, also per Cloudflare location, counted after the secret check
- Missing limiter bindings / Turnstile secret → fail closed
- Turnstile: must pass, action `membership`, hostname = request origin, 8s timeout, no fail-open
- Text: NFC, trimmed, whitespace collapsed; emails lowercased. Rejects `<`, `>`, control/bidi chars
- Structural validation only, not moderation. Escape on any future display
- Origin check is browser-only protection; email domain ≠ proven ownership. While the
  [email check](#email-check) is off, the first sign-up for an address owns it (issue #8 finding 1)

## Migrations

- Add new numbered file in `migrations/`. Never edit an applied one
- Migrations run **before** Worker deploy → keep compatible with currently deployed Worker
- Failed deploy after migration does not roll back schema
- `0001_membership.sql` is a fresh-DB baseline; doesn't upgrade DBs that ran older pre-launch files

Docs: [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/),
[rate limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/),
[cron triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/),
[workflow dispatch](https://docs.github.com/en/rest/actions/workflows#create-a-workflow-dispatch-event).

## Privacy rules

- Only schema + code in Git. Workflows never export/download/commit records
- Worker never logs bodies, IPs, or DB errors
- Export exposes display names only; token grants nothing else
- The Discord bot's lookup token grants only its four lookups, and its link token only writes Discord accounts; see [Discord bot](#discord-bot)
- `CLOUDFLARE_API_TOKEN` has D1 admin rights → secrets for trusted maintainers only
- Ignored: DB files, Wrangler state, local secrets, `backend/exports/`

## Troubleshooting

| Symptom                               | Fix                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 403 "Origin not allowed"              | `ALLOWED_ORIGINS` exact match, no trailing slash, redeploy Worker                                                                                 |
| 503 on every submit                   | `SUBMISSIONS_ENABLED` = `"true"`? `TURNSTILE_SECRET_KEY` set?                                                                                     |
| 403 bot verification                  | Site key / secret from same widget? Hostname allowed on widget?                                                                                   |
| Build fails "Configure MEMBER_NAMES…" | Set both `MEMBER_NAMES_EXPORT_*` in site build variables (D)                                                                                      |
| Build fails "export failed"           | Token mismatch API Worker vs site build vars, or wrong URL                                                                                        |
| Build fails "Configure both NOTION…"  | Only one of the two journal variables is set on the site build                                                                                    |
| Build fails "Journal: …"              | Notion was unreachable, or the token or data source ID is wrong. The message gives the HTTP status: 401 token, 404 not shared with the connection |
| Journal has no entries                | `[journal]` lines in the site build log; are both variables set?                                                                                  |
| Journal updates only once a day       | `Journal:` and `journal_` lines in the API Worker's logs                                                                                          |
| Wall not updated next day             | `SITE_DEPLOY_HOOK_URL` missing/wrong/deleted; check site build log                                                                                |

### Finding deployment and refresh errors

- Site initialization/build errors: **cseed-site → Deployments → View build history**.
  A stall before the build command begins cannot be caused by the member export fetch,
  which runs inside Astro and has a 30-second timeout. Cancel a stuck build and retry
  once. If initialization stalls again, keep the build ID and timestamps for Cloudflare
  support; check https://www.cloudflarestatus.com/.
- Daily refresh errors: **cseed-membership-api → Observability → Logs**.
  After deploying this configuration, fixed diagnostic messages and sanitized hook
  errors are persisted. Automatic invocation logs are disabled. Missing hook
  configuration, HTTP failures, and timeouts fail the cron instead of silently skipping.
- A `member_wall_build_accepted` message means a build request was accepted.
  Inspect **cseed-site** build history to confirm deployment completed.
- Older deployments used `redirect: 'error'` for the hook request. The Workers
  runtime rejects that option before sending the POST, but the catch block reports
  it as "deploy hook request failed or timed out." Deploy the fix using
  `redirect: 'manual'`; redirect responses still fail with their HTTP status.
- A `membership_submission_failed` message means an unexpected submission failure.
  Check Turnstile configuration, rate limiter bindings, and D1 migrations. Raw exceptions,
  request bodies, IPs, tokens, and member data are never logged by these diagnostics.
- `signup_email_limited`: Resend's per-second limit, or its daily or monthly quota, was reached. People
  saw "check your email" but got none; they can send it again once the quota resets.
- `signup_email_rejected`: wrong or revoked `RESEND_API_KEY`, or the `EMAIL_FROM` domain isn't verified.
- `signup_email_failed`: Resend was down or slow. `signup_cleanup_failed`: the cron could not delete
  expired pending sign-ups; check D1 and that migration `0005` ran.
- `discord_bot_lookup_failed`: a Discord bot request (lookup or `links`) got a 503. Check D1 and the `DISCORD_BOT_LIMITER` binding.
- Old errors cannot be recovered from logs that were disabled. These diagnostics apply
  after deployment; they do not establish the cause of an earlier failure.
