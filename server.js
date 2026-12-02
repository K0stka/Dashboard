import { createServer } from 'node:http';
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createInventory, createServerStats } from './komodo.js';

const env = process.env;
const stateDir = resolve(env.STATE_DIR || './data');
const statePath = join(stateDir, 'preferences.json');
mkdirSync(stateDir, { recursive: true, mode: 0o700 });
let preferences;
try {
  preferences = new Map(Object.entries(JSON.parse(readFileSync(statePath, 'utf8'))));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  preferences = new Map();
}

const komodo = {
  url: env.KOMODO_URL,
  key: env.KOMODO_API_KEY,
  secret: env.KOMODO_API_SECRET,
  servers: env.KOMODO_SERVERS ? JSON.parse(env.KOMODO_SERVERS) : {
    BytTorrent: 'http://byttorrent.pancake-ghost.ts.net:{port}',
    K0stkaVPS: 'http://vps.pancake-ghost.ts.net:{port}',
  },
};
const discover = createInventory(komodo);
const getServerStats = createServerStats({ ...komodo, servers: Object.keys(komodo.servers) });
let inventory;
let refreshing;

async function getInventory(force = false) {
  if (refreshing) return refreshing;
  if (!force && inventory && Date.now() - inventory.time < 30_000) return inventory;
  refreshing = discover().then(services => {
    inventory = { services, time: Date.now() };
    return inventory;
  }).finally(() => { refreshing = undefined; });
  return refreshing;
}

const files = new Map([
  ['/', ['public/index.html', 'text/html; charset=utf-8']],
  ['/stats.js', ['public/stats.js', 'text/javascript; charset=utf-8']],
  ['/background.js', ['public/generated/background.js', 'text/javascript; charset=utf-8']],
  ['/background.css', ['public/background.css', 'text/css; charset=utf-8']],
  ['/waves.css', ['public/generated/background.css', 'text/css; charset=utf-8']],
  ['/style.css', ['public/style.css', 'text/css; charset=utf-8']],
  ['/app.js', ['public/app.js', 'text/javascript; charset=utf-8']],
  ['/vendor/a11y-dialog.js', ['node_modules/a11y-dialog/dist/a11y-dialog.min.js', 'text/javascript; charset=utf-8']],
  ['/manifest.webmanifest', ['public/manifest.webmanifest', 'application/manifest+json']],
  ...['icon-192.png', 'icon-512.png'].map(file => ['/assets/' + file, ['assets/' + file, 'image/png']]),
  ...readdirSync(new URL('assets/apps/', import.meta.url))
    .filter(file => file.endsWith('.png'))
    .map(file => ['/assets/apps/' + file, ['assets/apps/' + file, 'image/png']]),
  ...['eye.svg', 'eye-off.svg', 'pencil.svg'].map(file => ['/assets/ui/' + file, ['assets/ui/' + file, 'image/svg+xml']]),
  ['/assets/icon.svg', ['assets/icon.svg', 'image/svg+xml']],
].map(([route, [file, type]]) => [route, [readFileSync(new URL(file, import.meta.url)), type]]));

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

const maxIconImageBytes = 256 * 1024;
const maxIconImageBase64Length = 4 * Math.ceil(maxIconImageBytes / 3);
const maxPreferenceBodyBytes = 8192 + 'data:image/svg+xml;base64,'.length + maxIconImageBase64Length;

async function body(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= maxPreferenceBodyBytes) chunks.push(chunk);
  }
  if (size > maxPreferenceBodyBytes) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}

function validIconColor(value) {
  return value == null ||
    (Number.isInteger(value) && value >= 0 && value < 8) ||
    (typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value));
}

function validIconImage(value) {
  if (value == null) return true;
  if (typeof value !== 'string') return false;
  const match = /^data:image\/(png|jpeg|svg\+xml);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[0].length !== value.length || match[2].length > maxIconImageBase64Length) {
    return false;
  }
  const [, type, encoded] = match;
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > maxIconImageBytes || bytes.toString('base64') !== encoded) return false;
  if (type === 'png') return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (type === 'jpeg') {
    return bytes.subarray(0, 3).toString('hex') === 'ffd8ff' &&
      bytes.subarray(-2).toString('hex') === 'ffd9';
  }
  // SVG data is only returned in JSON for use as an image, never as a document.
  let svg;
  try {
    svg = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimStart();
  } catch {
    return false;
  }
  if (svg.startsWith('<?xml')) {
    const end = svg.indexOf('?>');
    if (end === -1) return false;
    svg = svg.slice(end + 2).trimStart();
  }
  while (svg.startsWith('<!--')) {
    const end = svg.indexOf('-->');
    if (end === -1) return false;
    svg = svg.slice(end + 3).trimStart();
  }
  return /^<svg(?=[\s/>])/.test(svg);
}

function validUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'");
  try {
    const path = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && path.pathname === '/healthz') return send(res, 200, { ok: true });
    if (req.method === 'GET' && path.pathname === '/api/stats') {
      return send(res, 200, { servers: await getServerStats() });
    }
    if (req.method === 'GET' && path.pathname === '/api/services') {
      let snapshot;
      try {
        snapshot = await getInventory(path.searchParams.get('refresh') === '1');
      } catch (error) {
        return send(res, 502, { error: error.message });
      }
      const services = snapshot.services.map(service => {
        const saved = preferences.get(service.id);
        return {
          ...service,
          visible: saved?.visible ?? Boolean(service.url),
          customName: saved?.name ?? '',
          customUrl: saved?.url ?? '',
          iconColor: saved?.iconColor ?? null,
          iconImage: saved?.iconImage ?? null,
        };
      });
      return send(res, 200, { services, updatedAt: new Date(snapshot.time).toISOString() });
    }

    if (req.method === 'POST' && path.pathname === '/api/preferences') {
      if (req.headers['sec-fetch-site'] === 'cross-site' ||
          req.headers['content-type']?.split(';')[0] !== 'application/json') {
        return send(res, 415, { error: 'Use JSON from the dashboard.' });
      }
      const value = await body(req);
      if (typeof value?.id !== 'string' || typeof value.visible !== 'boolean' ||
          typeof value.name !== 'string' || typeof value.url !== 'string') {
        return send(res, 400, { error: 'A service, visibility, name and URL are required.' });
      }
      const { iconColor, iconImage } = value;
      if (!validIconColor(iconColor)) {
        return send(res, 400, { error: 'Invalid icon color.' });
      }
      if (!validIconImage(iconImage)) {
        return send(res, 400, { error: 'Use a PNG, JPEG or SVG image up to 256 KiB.' });
      }
      const name = value.name.trim();
      const url = value.url.trim();
      if (name.length > 120 || url.length > 2048 || !validUrl(url)) {
        return send(res, 400, { error: 'Use a name up to 120 characters and a full HTTP or HTTPS URL.' });
      }
      if (!inventory?.services.some(service => service.id === value.id)) {
        return send(res, 404, { error: 'Refresh to load this service before editing it.' });
      }

      const saved = preferences.get(value.id);
      const next = new Map(preferences).set(value.id, { ...saved, visible: value.visible, name, url,
        ...(iconColor === undefined ? {} : { iconColor }),
        ...(iconImage === undefined ? {} : { iconImage }),
      });
      const temporaryPath = statePath + '.tmp';
      writeFileSync(temporaryPath, JSON.stringify(Object.fromEntries(next)), { mode: 0o600 });
      renameSync(temporaryPath, statePath);
      preferences = next;
      return send(res, 200, { ok: true });
    }

    const file = files.get(path.pathname);
    if (file && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-cache' });
      return res.end(req.method === 'HEAD' ? undefined : file[0]);
    }
    return send(res, 404, { error: 'Page not found.' });
  } catch {
    return send(res, 500, { error: 'The dashboard could not complete this request.' });
  }
}).listen(Number(env.PORT || 8080), '0.0.0.0');
