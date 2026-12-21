// Breadth-first crawl of a running Reading Room. Returns Map route -> "status\nbody".
// `get(base, route)` fetches one route; the demo export passes its own, which
// renders in-process instead of asking a server.
const httpGet = async (base, route) => {
  const r = await fetch(base + route, { redirect: 'manual' });
  const loc = r.headers.get('location');
  return `${r.status}${loc ? ` -> ${loc}` : ''}\n${await r.text()}`;
};

export const hrefs = (html) => {
  const out = [];
  for (const m of html.matchAll(/href="(\/[^"]*)"/g)) {
    const h = m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    if (h.startsWith('/static/') || h === '/wander' || h.startsWith('#')) continue;
    out.push(h.split('#')[0]);
  }
  return out;
};

export async function crawl(base, get = httpGet) {
  const seen = new Map();
  const visit = async (route) => { if (!seen.has(route)) seen.set(route, await get(base, route)); return seen.get(route); };
  const vias = new Map(); // /p/ title -> via values seen in links
  let level = ['/'];
  const queued = new Set(level);
  while (level.length) {
    const next = new Set();
    for (const route of level.slice().sort()) {
      const body = await visit(route);
      for (const h of hrefs(body)) {
        const u = new URL(h, 'http://x');
        if (u.pathname.startsWith('/p/')) {
          const t = decodeURIComponent(u.pathname.slice(3));
          const via = u.searchParams.get('via');
          if (!vias.has(t)) vias.set(t, new Set());
          if (via) vias.get(t).add(via);
        }
        if (!queued.has(h)) { queued.add(h); next.add(h); }
      }
    }
    level = [...next].sort();
  }
  // Extras for every page: peek, contents (with and without via), plus fixed routes.
  const extras = ['/api/cloud', '/search?q=the', '/backroom'];
  for (const route of [...seen.keys()].sort()) {
    if (!route.startsWith('/p/')) continue;
    const t = decodeURIComponent(new URL(route, 'http://x').pathname.slice(3));
    extras.push(`/api/peek?t=${encodeURIComponent(t)}`);
    extras.push(`/api/contents?t=${encodeURIComponent(t)}`);
    for (const via of [...(vias.get(t) || [])].sort()) extras.push(`/api/contents?t=${encodeURIComponent(t)}&via=${encodeURIComponent(via)}`);
  }
  for (const route of extras) await visit(route);
  return seen;
}
