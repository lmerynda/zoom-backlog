# Install the Zoom Backlog app in Kiro Crew (for an AI agent)

This app is part of the user's personal Kiro Crew stack. **Normally you don't install it by
hand.** `lmerynda/kiro-crew-deploy` pins it as the component `zoom-backlog`, together with
Kiro Crew and the other apps, and its `INSTALL.md` rebuilds the whole stack from nothing.
Use this page only to install this one app into a Kiro Crew you already run, or to test a
change before it is published there.

The app lives in `apps/kiro-crew`. Its `README.md` explains what it does
and how it is built.

## Needs

- Kiro Crew 0.17 or newer (upstream main), with `kirocrew` and its data home
  (`KIROCREW_HOME`, default `%USERPROFILE%/.kiro/crew`).
- Node.js 20+ and npm, for the page bundle.
- A Zoom Backlog server the gateway can reach (`npm ci` then `npm start` at the repository root; see the root README).

## Steps

1. Build the installable folder (PowerShell, from the repository root):

   ```powershell
   cd apps/kiro-crew/ui
   npm ci
   npm run build
   cd ..
   ```

2. Trust the app's code. Current Kiro Crew binds trust to the source: a local folder needs
   the name in **both** lists (keep the names already there):

   ```powershell
   kirocrew config get agent.apps_trusted          # read the current lists first
   kirocrew config set agent.apps_trusted '[..., "zoom-backlog"]'
   kirocrew config set agent.apps_trusted_local '[..., "zoom-backlog"]'
   ```

   With only `agent.apps_trusted` set, install fails with "execution trust predates
   repository binding".

3. Install and enable from the built folder, then restart the gateway, or enable it from
   the dashboard's Library:

   ```powershell
   kirocrew app install "$PWD"
   kirocrew app enable zoom-backlog
   ```

   `kirocrew app install` refuses an app that is already installed. To update it,
   uninstall it first (`kirocrew app uninstall zoom-backlog` keeps the app's data), then
   install again. `kirocrew app update` does not run on native Windows.

4. Open **Zoom Backlog** in the sidebar, press Open Settings and save the server's address, such as
   `http://127.0.0.1:5190`. There is no default.

## Check

- `kirocrew app list` shows `zoom-backlog` enabled, and the app's page opens in the dashboard.
- Settings on that page says Connected, with the number of products.
- The app's own tests pass: `python -m unittest discover -s apps/kiro-crew/tests` (use the gateway's Python (the install dir's .venv)).

Do not push, and do not turn on CI for this repo unless the user asks.
