# Zoom Backlog

A zoomable backlog for several products. Meeting transcripts and notes go in; a Claude Code groomer on this PC keeps
each product's items crisp and its plan for the next week and month clear. Zoom from all products to a product's
This week / This month / Later, into epics and items, and down to the transcript lines each one came from. Every
change, the groomer's or yours, is in the change log with one-click Undo; a groom pass reads as one card you can replay
on the map. Every commitment shows why it exists: the quotes it rests on in the order they were said, and what the log
did with it since; W lays that trail out on the map, and in a transcript each cited line shows the items and goals it
shaped. An item can wait on another product's item; B (or Follow blockers) lays a dependency chain out on the map with
what to unblock first, and finishing a blocker opens the locks of what was waiting on it. On a phone a bottom bar under
the thumb holds Back, Map, Plan (the place as a page to scroll, in step with the map) and Changes; at 200% zoom one
pane at a time (Map, Details, Evidence, Edit, Changes) gives reading the room.

- Run: `npm install`, `npx vite build`, then `BACKLOG_DATA=<data folder> node server/main.ts` (port 5190, or `PORT`).
  The data folder lives outside the repo: transcripts are private. This repo holds source only; how and where it is
  deployed (data folder, start script, network address) is kept with the deployment, never committed here.
  There is no sign-in, so it listens on 127.0.0.1 only; `HOST=<address>` opts in to another address. It answers only
  requests addressed to localhost, an IP address or `HOST`, refuses any request a browser marks as coming from another
  site (Origin), and takes JSON bodies only as `content-type: application/json`. Behind a reverse proxy that keeps
  the browser's Host (an HTTPS front on another port), name the page in `PUBLIC_ORIGINS`, comma-separated full origins
  such as `PUBLIC_ORIGINS=https://name.example:8450`: a request addressed to that host and port is accepted, and its
  Origin, when sent, must be that exact origin. None by default; a malformed entry stops the server at start.
- Upgrade: a data folder from before products had slots (their fixed places on the portfolio) stops the server with
  a message; `node scripts/migrate-slots.mjs <data folder>` gives each product its slot in its current order, once,
  after keeping `products.json.before-slots`.
- Develop: the server as above plus `npx vite` (port 5191, proxies /api).
- Groom: in a Claude Code session in this folder, `/groom-backlog <product>` or `/groom-backlog all`
  (`.claude/skills/groom-backlog/SKILL.md`). It works through `node scripts/backlog.mjs`.
- Test: `npx vitest run` (API, against a real server process) and `node scripts/viewer-test.mjs` (browser, against
  the fake server in `scripts/fake-server.mjs`). Per-feature browser suites live in `scripts/viewer/`, one file each on
  a shared harness: `node scripts/viewer/run.mjs [suite ...]` (ports from `VIEWER_TEST_PORTS`, as above).
  Both browser runners need `CHROME_LOCK`: a folder every browser run on the machine waits for, so only one headless
  Chromium runs at a time, or `CHROME_LOCK=none` to run without one (`scripts/chrome-lock.mjs`).
- Stress: a two-year program of 12 teams (about 670 items) through the real API, into an empty data folder of its
  own: `PORT=5290 BACKLOG_DATA=<empty folder> node server/main.ts`, then
  `BACKLOG_URL=http://127.0.0.1:5290 node scripts/seed-program.mjs`. What it found:
  [docs/research/2026-11-29-stress-12-teams.md](docs/research/2026-11-29-stress-12-teams.md).
- Private-details check: `npx vitest run test/private.test.ts` refuses machine paths, private hostnames and email
  addresses in tracked files.
- In another app's page: `/?embed=1` in a frame is the map without its bar. The page around it gives the colours and
  faces, keeps the address and the history, and has Back, the crumbs, Search and Help (`src/embed.ts` says what the two
  tell each other). It answers only a page served from this machine; framed by any other it is the whole viewer.
- Kiro Crew: `apps/kiro-crew` is a Kiro Crew app with a Zoom Backlog page in the Crew dashboard, the map in it, and a
  backlog agent for Crew chat, all through this server. Install and tests: [apps/kiro-crew/README.md](apps/kiro-crew/README.md).

Design and the reasons behind it: [docs/design.md](docs/design.md). Terms: [GLOSSARY.md](GLOSSARY.md).
