# Zoom Backlog for Kiro Crew

A [Kiro Crew](https://github.com/kirodotdev/KiroCrew) app that brings a running Zoom Backlog server into the Crew
dashboard:

- **Products**: every product with its week and month goals, its open items and the material that waits for grooming.
- **Items**: the items of all products in one list, found by words, product, time and status.
- **A product**: its backlog by time (this week, this month, each quarter, later) under the goals, its material, and
  every change, one card per grooming run. An item opens in full: what it waits for and holds up, also in other
  products, the words it came from with their place in the meeting, and what happened to it.
- **Map**: the zoomable map of every product, in the dashboard's own colours and fonts. "Open the map" on a product and
  "Open on the map" on an item lead to their place on it; "Open this product" and "Open this item" lead back.
- **Beside a chat**: a tab in the chat's side panel shows what the chat is about, as it changes: a product's goals, its
  week, the material that waits and the agent's latest steps, or where an item stands and whose words it came from. A
  chat opened here knows its product or item; in any other the person picks it once, and that chat remembers it. A product its agent starts to groom later comes to
  the front.
- **What a person does here**: starts a product, adds a transcript or notes (pasted, or a `.txt`, `.md`, `.vtt` or `.srt` file), undoes
  a change or undoes the undo, and hands the grooming to the agent.
- **`zoom-backlog-groomer` agent** with the **`zoom-backlog` skill**: answers backlog questions and grooms products from
  Crew chat through the server's HTTP API, one undoable change per decision with quoted evidence (the rules of
  `.claude/skills/groom-backlog`). Each product has one grooming chat, and each item of a product one of its own, on each
  server: the same name on another server is another chat. The product's page shows while the grooming runs, or waits for an answer. Opening a chat puts the request into it, not
  sent. A chat that holds text not sent yet is opened as it is, and one that exists keeps the name a person gave it. A
  request is what a person would write and one link: "Groom Atlas Search" and the product's address on the page.
  Everything else the agent gets with one command from that link, `skills/zoom-backlog/scripts/backlog.py`: the server's
  address, where the product or item stands, the last decisions, the new material line by line, the link to end with and
  the rules of the work. Its prompt and the skill both begin with that command.
- **Bell**: when a grooming run ends, one note says what it did ("Atlas Search is groomed: 5 added, 2 moved") and opens
  it. A person's own changes never ring.
- **Command bar**: "Groom a product", "What is planned this week?" and "Find who asked for it". They run in the
  dashboard's own agent with the skill, because the dashboard refuses a command that names an app's agent unless its
  chats run on Kiro or KAS.

## Addresses

Every place has an address under `/apps/zoom-backlog`, so links, Back, reload and the bell lead to it:

| Address | Place |
|---|---|
| `?view=items&q=&horizon=&status=&in=<product>` | the items of all products, filtered |
| `?view=map&at=&in=&cite=` | the map: the card selected, the one it is in, the line being read |
| `?view=settings` | the server's address |
| `?product=<id>` | a product's backlog; `q`, `horizon` and `status` filter it |
| `?product=<id>&tab=material`, `?product=<id>&tab=changes` | its material, its changes |
| `?product=<id>&tab=changes&pass=<runId>` | one grooming run |
| `?product=<id>&item=<id>` | an item |
| `?product=<id>&source=<id>&line=<from>-<to>` | a source, with those lines marked |

Every place a person opens is a step for the browser's Back, a tab too; filters change the step they are in. The arrow in
the header goes back to the step before. When that was not in the app, it leads to the products and leaves no step behind.

## The map and the tab beside a chat

The map is the server's own viewer in a frame (`MapView.tsx`, `MapFrame.tsx`; its side is `src/embed.ts`). It needs a
dashboard open on its own machine: the viewer answers no other page. From another machine the Map tab says so, and
offers the map in a browser tab when that machine can reach the server. The frame adds no steps to the history. What one
goes into on the map is a step of the page, a selection changes the step one is in, and another theme draws the map anew.

The tab (`Panel.tsx`, a bundle of its own in `dist/panel.mjs`) reads the server and the product or item off the key of the
app's own chats (`subjectOf` in `chat.ts`). While the page follows another server than the chat's, the tab says so and shows
nothing of the same name. What a person picks for another chat is kept in the browser with its server under that chat's
key, for every window of that chat, and forgotten once the server says it is gone; the time it was picked at stays, so that no older
pass comes back in its place. A pass of that chat's own agent is known by the
end of its `runId`, a sum of the chat's key that the agent's command puts there (`markOf` in `chat.ts`, `chat_mark` in
`backlog.py`): one begun after the pick replaces it. The tab asks
the backend for changes like the page does, and stops while it is hidden.

## How it fits together

```
dashboard page ──/apps/zoom-backlog/api/*──▶ gateway proxy (signs HMAC)
                                                │
          bell ◀── grooming.py ◀── backlog.py ◀─┤ backend/server.py (stdlib, gateway's Python)
                                                │ the server's HTTP API
                                                ▼
                                       Zoom Backlog server  ◀── agent (curl, same API)
```

The backend reads every product anew when it changed, asking every 3 seconds (`backlog.py`). The page asks the backend
for its status every 4 seconds and reads again only when something changed. When the server stops, the page says so
once, keeps the last read on screen and says how old it is. It does the same when a single read fails, and makes that
read again every 4 seconds. The app cannot start the server. When the Stack app is installed, the notice links to it.

Material being added is one draft per product (`ui/src/material.ts`), kept while the dashboard is open in the tab: Back,
another page and a closed dialog leave it, "Discard" and a save end it. Nothing can be edited while it is saved.

A draft and an undo belong to the server they were made for: each write names the server on screen as `server`, and the backend answers
409 `server_changed` and writes nothing once the page follows another one. The dialog then says where the text was meant
for, keeps it, and sends it to the new server only after "Use it for …".

Captions follow one rule, `readCaptions` in `src/core/sources.ts`, here and in the server's own upload of a `.vtt` or
`.srt` file: only what carries no meaning goes by itself (times, cue numbers of digits, the WEBVTT header, blocks of pure
styling). Every other line stays, named cues and notes too. "Only what was said" leaves those out as well, and the
dialog names them first. The page sends the text as it will be stored.

| Route | |
|---|---|
| `GET /api/status` | the server's address, whether it answers, and a `version` that changes with the backlog |
| `PUT /api/config` `{backlog_url}` | saves the address |
| `GET /api/products`, `GET /api/products/:id/sources/:sourceId` | as the server answers them |
| `GET /api/products/:id` | the same, with the `server` it came from and its short `server_id` |
| `POST /api/products` `{server, name, vision}` | creates a product |
| `GET /api/items` | the items of all products, each blocker as `<product>/<item>` |
| `GET /api/passes/:mark` | the product and the beginning of the newest pass whose `runId` ends with a chat's mark, or null |
| `POST /api/products/:id/sources` `{server, kind, title, occurredOn, text}` | adds material, word for word |
| `POST /api/products/:id/changes/:seq/undo` `{server}` | undoes a change |

Anything else is 404: from the page nothing else can be changed. The backend rejects every `/api` request without a
valid gateway proxy signature (`X-KiroCrew-Proxy`, HMAC-SHA256 over `timestamp:METHOD:target:sha256(body)`, ±60 s);
only `/health` answers unsigned. A server that cannot be reached is a 502, no address set a 409 `not_configured`.

An error is `{code, error, detail}`: `error` says in words what did not work and what to do, `detail` is the raw reason
(an address, an exception), or null. What the server is known to refuse is translated (`REFUSALS` in `backlog.py`); any
other answer, whatever its status, keeps its reason in `detail`, because it may come from another program. The page shows the words, with Retry, the Settings when the address may be the cause,
and "Ask the agent to fix it", and keeps the reason under a closed "Details". An error without `detail` did not come from
this backend, so all of it is a raw reason.

What looks like a secret is masked in every text that leaves the app for a chat or the bell, and in every error it shows
(`ui/src/mask.ts` and `backend/mask.py`, rule for rule the same). The ids of products, items, sources and passes are
addresses, not text, so they stand as they are in links and in the keys of chats, also an id made from a product's name.

A grooming run is the groomer's changes with one `runId`. It has ended when it marks its material groomed
(`grooming.py`). A run that only went quiet may be waiting for an approval, so it does not ring. Each run rings once:
`data/told.json` names the runs already told and is written before the bell rings, so a note waits while that file cannot
be written. A change that was undone and redone counts.

A `told.json` or `config.json` that cannot be read does not stop the backend: it is kept as `told.damaged.json` or
`config.damaged.json` and logged. The runs that have ended by then count as told, and the page asks for the address again.

The agent cannot call the backend (it holds no gateway signature), so it calls the Zoom Backlog server directly. Its
command reads the address from the app's `data` folder (`backend/settings.py`). A link may be opened, and a request sent,
long after it was written, when the page follows another server on which the same id is another product. So every link
says which server it is of: `&server=`, 8 characters made from the server's address (`server_id`). The page adds it to the
address of what it opens, and says so in place of a thing that is on another server. A link without the id opens on the
server the page follows, and of a name that stands twice in an address the page reads the first value. The command refuses a link of another
server, and one that does not say of which, before it reads anything. Without a link it reads the server the page follows,
and every answer begins with its address.

The command only reads: a `config.json` it cannot use stays as it is. It takes the page's link in full, short, or as the
path Git Bash makes of it (its own folder in front, no other), and opens exactly what the link names, by its id; a search
by name and `all` are for words that are no link. A link that is not the page's own, or names two things, is refused in one
sentence. It does not compare the host name (the dashboard may be open under another one), but takes nothing
in its place that is not a machine's name or address with or without a port, and says first that it read this computer's data. It prints the material word for word, because evidence quotes it exactly, but of what
it was asked it repeats only the ids of things. A request for the agent names the view, the thing that is open and its server
(`thingAt` in `thing.ts`), never a search, a filter or anything else in the address.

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
Zoom Backlog server (`node server/main.ts`) on an empty temporary data folder, and drives it with signed requests; a
stand-in gateway takes its bell notes. `tests/test_look_up.py` runs the agent's command against such a server.
`tests/test_agent.py` checks that the agent is given its skill and begins with that command.
`tests/test_grooming.py` checks when a grooming run counts as ended and what is said of it. Stdlib only; from the
repository root:

```bash
python -m unittest discover -s apps/kiro-crew/tests
```

`ui/test` mounts the real page in jsdom and walks it by its addresses, with plain stand-ins for the kit that exists
only inside the dashboard:

```bash
cd apps/kiro-crew/ui && npm ci && npm test
```
