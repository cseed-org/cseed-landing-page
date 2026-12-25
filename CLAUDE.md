# Notes for AI assistants working on this site

- This site has a sprout mascot that walks on the text and comments on what he is standing on. His comments name real facts (programs, times, goals, page content), so they go stale when the site changes. **Before you finish a task that changes page copy, programs, dates, goals, pages, routes, labels or layout, read "The sprout mascot" in `README.md` and update `src/mascot/c-sprout-guy.js` (`CONTEXT`, `PAGE_CONTEXT`, `OFF_PAGES`, the walkable-text filter) to match.** Then run `npm run build:sprout`.
- Edit `src/mascot/c-sprout-guy.js`, never `public/scripts/c-sprout-guy.min.js` (it is generated).
- Node is needed for npm scripts. The backend is its own package in `backend/`.
