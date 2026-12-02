<img src="assets/icon.svg" width="64" height="64" alt="">

# Home Lab Dashboard

A private service launcher for running containers in Komodo. Search by service or server name. In **Manage services**, choose what appears and override the imported name or launch URL. Clear either field to restore its default. Services with published TCP ports appear by default. Services without a published port are available in Manage services for manual linking. When several ports are available, the lowest host port is the default and the other ports are offered as URL suggestions.

The default URLs use `http://byttorrent.pancake-ghost.ts.net:{port}` on BytTorrent and `http://vps.pancake-ghost.ts.net:{port}` on K0stkaVPS. Set `KOMODO_SERVERS` to a JSON object mapping different Komodo server names to URL templates if needed.

## Komodo deployment

The `homelab-dashboard` stack on BytTorrent uses Komodo's UI-defined Compose source and builds a local image. Run `node scripts/compose.js` from the checkout to generate the Compose source after editing the app. Paste it into the stack's Compose editor and deploy with **Run build** enabled and **Auto pull** disabled. The generator embeds the application sources in the Compose build so the stack can build without a private GitHub checkout.

Set the following in the stack environment. The two values in double brackets are Komodo secret variables. Use a dedicated API identity with read access to each inventoried server.

```dotenv
KOMODO_URL=https://komodo.pancake-ghost.ts.net
KOMODO_API_KEY=[[HOMELAB_DASHBOARD_API_KEY]]
KOMODO_API_SECRET=[[HOMELAB_DASHBOARD_API_SECRET]]
DASHBOARD_PUBLISH=100.89.5.109:8787
```

The published port is bound to the BytTorrent Tailscale address. Anyone who can reach the dashboard can edit its shared preferences. The Compose volume keeps those preferences across image rebuilds and redeploys.

## Local development

Use Node.js 24. Set `KOMODO_URL`, `KOMODO_API_KEY`, and `KOMODO_API_SECRET` in the process environment or an ignored `.env` file and run `node --env-file=.env server.js`. The app uses port `8080` and stores preferences under `./data` by default. Override either with `PORT` or `STATE_DIR`.

Run `npm test` to verify discovery and preference handling against a mock Komodo API.
