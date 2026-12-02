function komodoRead({ url, key, secret }) {
  return async (type, params) => {
    if (!url || !key || !secret) throw new Error('Komodo credentials are missing.');
    return fetch(url.replace(/\/+$/, '') + '/read', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Key': key,
        'X-Api-Secret': secret,
      },
      body: JSON.stringify({ type, params }),
    });
  };
}

function serverInventory({ url, key, secret, server, linkTemplate }) {
  if (!linkTemplate.includes('{port}')) throw new Error('SERVICE_URL_TEMPLATE must include {port}.');
  const example = new URL(linkTemplate.replaceAll('{port}', '8080'));
  if (!['http:', 'https:'].includes(example.protocol)) throw new Error('Service links must use HTTP or HTTPS.');

  return async function discover() {
    const read = komodoRead({ url, key, secret });
    const list = type => read(type, { server });

    let response;
    try {
      response = await list('ListDockerContainers');
      if (response.status === 400 || response.status === 422) {
        const error = await response.text();
        if (error.includes('unknown variant') && error.includes('ListDockerContainers')) {
          response = await list('ListContainers');
        }
      }
    } catch {
      throw new Error('Could not reach Komodo.');
    }
    if (!response.ok) throw new Error(`Komodo returned HTTP ${response.status} for ${server}.`);
    const containers = await response.json().catch(() => null);
    if (!Array.isArray(containers)) throw new Error('Komodo returned an invalid container list.');

    return containers
      .filter(container => container?.state?.toLowerCase() === 'running' && typeof container.name === 'string')
      .map(container => {
        const name = container.name.replace(/^\//, '');
        const ports = [...new Set((container.ports ?? [])
          .filter(port => port.Type === 'tcp' && !/^(127\.|::1$)/.test(port.IP ?? ''))
          .map(port => port.PublicPort)
          .filter(port => Number.isInteger(port) && port > 0 && port <= 65535))]
          .sort((a, b) => a - b);
        return {
          id: JSON.stringify([server, name]),
          name,
          server,
          image: typeof container.image === "string" ? container.image : undefined,
          portUrls: ports.map(port => linkTemplate.replaceAll('{port}', String(port))),
          ports,
          url: ports.length ? linkTemplate.replaceAll('{port}', String(ports[0])) : null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  };
}

export function createInventory({ servers, ...credentials }) {
  const sources = Object.entries(servers).map(([server, linkTemplate]) =>
    serverInventory({ ...credentials, server, linkTemplate }));
  if (!sources.length) throw new Error('Configure at least one Komodo server.');
  return async () => (await Promise.all(sources.map(discover => discover()))).flat()
    .sort((a, b) => a.name.localeCompare(b.name) || a.server.localeCompare(b.server));
}

export function createServerStats({ servers, ...credentials }) {
  const read = komodoRead(credentials);
  let snapshot;
  let pending;
  async function getServer(server) {
    const response = await read('GetHistoricalServerStats', { server, granularity: '1-min' });
    if (!response.ok) throw new Error('Server stats unavailable.');
    const { stats } = await response.json();
    if (!Array.isArray(stats)) throw new Error('Invalid server stats.');
    return stats.filter(row => Number.isFinite(row.ts) && Number.isFinite(row.cpu_perc)
        && Number.isFinite(row.mem_used_gb) && Number.isFinite(row.mem_total_gb) && row.mem_total_gb > 0)
      .sort((a, b) => a.ts - b.ts)
      .slice(-60)
      .map(row => ({
        time: row.ts, cpu: row.cpu_perc, memory: 100 * row.mem_used_gb / row.mem_total_gb,
      }));
  }
  return async () => {
    if (pending) return pending;
    if (snapshot && Date.now() - snapshot.updatedAt < 45_000) return snapshot.servers;
    pending = Promise.allSettled(servers.map(getServer)).then(results => {
      const current = results.map((result, index) => ({
        name: servers[index],
        samples: result.status === 'fulfilled' ? result.value : [],
      }));
      snapshot = { updatedAt: Date.now(), servers: current };
      return current;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
