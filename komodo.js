function serverInventory({ url, key, secret, server, linkTemplate }) {
  if (!linkTemplate.includes('{port}')) throw new Error('SERVICE_URL_TEMPLATE must include {port}.');
  const example = new URL(linkTemplate.replaceAll('{port}', '8080'));
  if (!['http:', 'https:'].includes(example.protocol)) throw new Error('Service links must use HTTP or HTTPS.');

  return async function discover() {
    if (!url || !key || !secret) throw new Error('Komodo credentials are missing.');

    async function list(type) {
      return fetch(url.replace(/\/+$/, '') + '/read', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          'Content-Type': 'application/json',
          'X-Api-Key': key,
          'X-Api-Secret': secret,
        },
        body: JSON.stringify({ type, params: { server } }),
      });
    }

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
