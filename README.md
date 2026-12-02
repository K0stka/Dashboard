<img src="assets/icon.svg" width="64" height="64" alt="">

# Dashboard

A private service launcher for running containers in Komodo. Search by service or server name. In **Manage services**, choose what appears and override the imported name or launch URL. Clear either field to restore its default. Services with published TCP ports appear by default. Services without a published port are available in Manage services for manual linking. When several ports are available, the lowest host port is the default and the other ports are offered as URL suggestions.

The default URLs use `http://byttorrent.pancake-ghost.ts.net:{port}` on BytTorrent and `http://vps.pancake-ghost.ts.net:{port}` on K0stkaVPS. Set `KOMODO_SERVERS` to a JSON object mapping different Komodo server names to URL templates if needed.

## Komodo deployment

The `dashboard` stack on BytTorrent loads `compose.komodo.yaml` from the linked `Dashboard` Komodo repository. Enable **Run build** and disable **Auto pull** so the stack builds the local image from the repository's `Dockerfile` on BytTorrent. KomodoCI deploys the stack directly after a push to `main`.

Set the following in the stack environment. The two values in double brackets are Komodo secret variables. Use a dedicated API identity with read access to each inventoried server.

```dotenv
KOMODO_URL=https://komodo.pancake-ghost.ts.net
KOMODO_API_KEY=[[DASHBOARD_API_KEY]]
KOMODO_API_SECRET=[[DASHBOARD_API_SECRET]]
DASHBOARD_PUBLISH=100.89.5.109:8787
```

The published port is bound to the BytTorrent Tailscale address. Anyone who can reach the dashboard can edit its shared preferences. The Compose volume keeps those preferences across image rebuilds and redeploys.

## Local development

Use Node.js 24 and run `npm ci`. Set `KOMODO_URL`, `KOMODO_API_KEY`, and `KOMODO_API_SECRET` in the process environment or an ignored `.env` file and run `npm start` or `npm run build && node --env-file=.env server.js`. The app uses port `8080` and stores preferences under `./data` by default. Override either with `PORT` or `STATE_DIR`.

Run `npm test` to verify discovery and preference handling against a mock Komodo API.

## Launcher icons

App logos are bundled from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) and [selfh.st Icons](https://github.com/selfhst/icons) (Immich). Dashboard matches them against the image and container name reported by Komodo. Other services get a colored tile automatically.

The web app manifest supports standalone installation when Dashboard is served over HTTPS. The default BytTorrent HTTP address remains usable as a browser launcher.

The animated background uses [React Bits Waves](https://reactbits.dev/backgrounds/waves), pinned to revision `249231e`. Its source and license are in `src/react-bits-waves`. The app uses a static background when reduced motion is enabled or WebGL 2 is unavailable.
