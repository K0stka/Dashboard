import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const files = [
  'server.js', 'komodo.js', 'package.json',
  'public/index.html', 'public/style.css', 'public/app.js', 'assets/icon.svg',
];
const source = Object.fromEntries(files.map(path => [
  path, readFileSync(new URL('../' + path, import.meta.url), 'utf8'),
]));
const payload = gzipSync(JSON.stringify(source)).toString('base64');
const unpack = "const fs=require('node:fs');const path=require('node:path');const z=require('node:zlib');for(const [file,text] of Object.entries(JSON.parse(z.gunzipSync(Buffer.from(process.argv[1],'base64'))))){fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text)}";

process.stdout.write(`services:
  dashboard:
    image: homelab-dashboard:local
    build:
      context: .
      dockerfile_inline: |
        FROM node:24-alpine
        WORKDIR /app
        RUN mkdir /data && chown node:node /data
        RUN node -e "${unpack}" "${payload}"
        USER node
        CMD ["node", "server.js"]
    restart: unless-stopped
    environment:
      KOMODO_URL: \${KOMODO_URL}
      KOMODO_API_KEY: \${KOMODO_API_KEY}
      KOMODO_API_SECRET: \${KOMODO_API_SECRET}
      STATE_DIR: /data
    ports:
      - "\${DASHBOARD_PUBLISH:?Set DASHBOARD_PUBLISH}:8080"
    volumes:
      - preferences:/data
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 30s
      timeout: 5s
volumes:
  preferences:
`);
