import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

test('discovers running containers and restores preferences after restart', async t => {
  const calls = [];
  const mock = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const request = JSON.parse(Buffer.concat(chunks));
    calls.push(request);
    const ports = request.params.server === 'BytTorrent' ? [
      { PublicPort: 1024, IP: '127.0.0.1', Type: 'tcp' },
      { PublicPort: 1025, IP: '0.0.0.0', Type: 'udp' },
      { PublicPort: 8081, IP: '0.0.0.0', Type: 'tcp' },
      { PublicPort: 8081, IP: '::', Type: 'tcp' },
      { PublicPort: 8080, IP: '0.0.0.0', Type: 'tcp' },
    ] : [];
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([
      { id: String(calls.length), name: 'media', state: 'running', ports },
      { name: 'stopped', state: 'exited' },
    ]));
  }).listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => mock.close());
  const stateDir = await mkdtemp(join(tmpdir(), 'dashboard-test-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const address = 'http://127.0.0.1:' + port;

  let child;
  async function stop() {
    if (child?.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
  t.after(stop);
  async function start() {
    child = spawn(process.execPath, ['server.js'], {
      env: {
        ...process.env,
        PORT: String(port), STATE_DIR: stateDir,
        KOMODO_URL: 'http://127.0.0.1:' + mock.address().port,
        KOMODO_API_KEY: 'test-key', KOMODO_API_SECRET: 'test-secret',
        KOMODO_SERVERS: '',
      },
      stdio: 'inherit',
    });
    for (let i = 0; i < 100; i++) {
      if ((await fetch(address + '/healthz').catch(() => null))?.ok) return;
      await delay(20);
    }
    throw new Error('Dashboard did not start.');
  }
  const services = async () => (await (await fetch(address + '/api/services?refresh=1')).json()).services;
  const save = data => fetch(address + '/api/preferences', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });

  await start();
  const [media, remote] = await services();
  assert.equal(calls.length, 2);
  assert.equal(media.server, 'BytTorrent');
  assert.equal(media.url, 'http://byttorrent.pancake-ghost.ts.net:8080');
  assert.deepEqual(media.ports, [8080, 8081]);
  assert.equal(media.visible, true);
  assert.equal(remote.server, 'K0stkaVPS');
  assert.equal(remote.visible, false);
  assert.notEqual(media.id, remote.id);
  assert.equal((await save({ id: media.id, name: '', url: 'javascript:alert(1)', visible: true })).status, 400);
  const preference = { id: media.id, name: 'My Media', url: 'https://media.example.test/', visible: false };
  assert.equal((await save(preference)).status, 200);

  await stop();
  await start();
  const [saved, untouched] = await services();
  assert.equal(saved.id, media.id);
  assert.equal(saved.customName, preference.name);
  assert.equal(saved.customUrl, preference.url);
  assert.equal(saved.visible, false);
  assert.equal(untouched.customName, '');
  assert.equal((await save({ ...preference, name: '', url: '', visible: true })).status, 200);
  const [restored] = await services();
  assert.equal(restored.customName, '');
  assert.equal(restored.customUrl, '');
  assert.equal(restored.url, media.url);
  assert.equal(restored.visible, true);
});
