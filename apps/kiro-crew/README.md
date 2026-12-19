# Zoom Backlog for Kiro Crew

A [Kiro Crew](https://github.com/kirodotdev/KiroCrew) app that brings a running Zoom Backlog server into the Crew
dashboard:

- **Zoom Backlog page**: every product with its week and month goals, open items and ungroomed sources; per product
  the plans with their windows, the backlog by horizon (this week, this month, each quarter, later) with epics and
  their items in rank order, the sources and the recent changes. It reads only, and re-reads every 30 seconds while
  it is on screen.
- **`zoom-backlog-groomer` agent** with the **`zoom-backlog` skill**: answers backlog questions and grooms products
  from Crew chat through the same HTTP API, one undoable change per decision with quoted evidence (the rules of
  `.claude/skills/groom-backlog`). The page's "Ask the backlog agent" and "Groom with the agent" buttons open a
  drafted chat with it.

## How it fits together

```
dashboard page ──/apps/zoom-backlog/api/*──▶ gateway proxy (signs HMAC)
                                                │
                                                ▼
                                 backend/server.py (stdlib, gateway's Python)
                                                │ GET /api/products[/:id[/sources/:sourceId]]
                                                ▼
                                       Zoom Backlog server  ◀── agent (curl, same API)
```

The backend rejects every `/api` request without a valid gateway proxy signature (`X-KiroCrew-Proxy`, HMAC-SHA256
over `timestamp:METHOD:target:sha256(body)`, ±60 s); only `/health` answers unsigned. It forwards reads only:
`GET /api/products`, `GET /api/products/:id` and `GET /api/products/:id/sources/:sourceId`, passed through as the
server answers them. Anything else is 404 or 405, so the page cannot change the backlog. An unknown product is the
server's 404; an unreachable or foreign server is a 502 naming the URL; no URL set is a 409 `not_configured`.

The agent cannot call the backend (it holds no gateway signature), so it calls the Zoom Backlog server directly, at
the URL the page stores.

## Install

1. Run a Zoom Backlog server the gateway can reach (see the repository README).
2. Trust the app's code: its name in both `agent.apps_trusted` and `agent.apps_trusted_local`
   (see `INSTALL.md`, step 2). The backend is executable code; without both, the install
   reports `app_execution_denied` or "execution trust predates repository binding".
3. Build the page bundle, then install and enable the app:

   ```bash
   cd apps/kiro-crew/ui && npm ci && npm run build && cd ..
   kirocrew app install "$PWD"
   kirocrew app enable zoom-backlog
   ```

4. Open **Zoom Backlog** in the sidebar and set the server's URL in Settings, such as `http://127.0.0.1:5190`. There
   is no default. The setting is stored in `data/config.json` inside the installed app, which survives app updates,
   and the agent reads it from there.

After changing the page, rebuild `ui/dist` and use the app's **Update** action in the App Store, or reinstall it.

## Tests

`tests/test_backend.py` starts the real backend from a copy of the app, the way the gateway does, in front of a real
Zoom Backlog server (`node server/main.ts`) on an empty temporary data folder, and drives it with signed requests.
Stdlib only; from the repository root:

```bash
python -m unittest discover -s apps/kiro-crew/tests
```

`ui/test` mounts the real page in jsdom, with plain stand-ins for the kit that exists only inside the dashboard:

```bash
cd apps/kiro-crew/ui && npm ci && npm test
```
