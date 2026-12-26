// KoraStock RC8 Core release service worker; pin the exact deployed shell.
const SCOPE = new URL(self.registration.scope);
const CACHE_PREFIX = `erp-shell-scoped:${encodeURIComponent(SCOPE.href)}:`;
const CACHE = CACHE_PREFIX + 'warehouse-1.7.2-d2ba001197a2-pwa-id-pin1';
const CORE_TIMEOUT_MS = 10000;
const OPTIONAL_TIMEOUT_MS = 6000;
const CDN_TIMEOUT_MS = 12000;
const INDEX = new URL('index.html', SCOPE).href;
const ROOT = SCOPE.href;
const INDEX_SHA256 = 'd2ba001197a2762226ea55712516d915ac241806fc0d8a6b5304d8d8d185e6b7';
const OPTIONAL = new Map([
  ['manifest.json', /^(application\/(manifest\+json|json))\b/i],
  ['icon.svg', /^image\/svg\+xml\b/i],
  ['icon-192.png', /^image\/png\b/i],
  ['icon-512.png', /^image\/png\b/i],
  ['icon-maskable-512.png', /^image\/png\b/i],
].map(([p,t]) => [new URL(p,SCOPE).href,t]));
const CDN = new Map([
  ['https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js', /^(application|text)\/(javascript|ecmascript|x-javascript)\b/i],
  ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', /^(application|text)\/(javascript|ecmascript|x-javascript)\b/i],
]);
const HTML = /^text\/html\b/i;

async function fetchPublic(url, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { credentials:'omit', redirect:'error', cache:'no-store', signal:controller.signal });
  } finally { clearTimeout(timer); }
}
function cacheable(res, type) {
  return !!res && res.ok && res.status === 200 && !res.redirected && res.type !== 'opaque' &&
    type.test(res.headers.get('content-type') || '') &&
    !/(?:^|,)\s*(?:private|no-store)\b/i.test(res.headers.get('cache-control') || '') &&
    !/\b(?:cookie|authorization)\b|\*/i.test(res.headers.get('vary') || '');
}
async function assertShellVersion(url, res) {
  if (url !== INDEX) return;
  const digest = await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer());
  const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
  if (actual !== INDEX_SHA256) throw Error('SHELL_VERSION_MISMATCH');
}
async function provision(cache, url, type, timeout) {
  const res = await fetchPublic(url, timeout);
  if (!cacheable(res, type)) throw Error('UNSAFE_STATIC_RESPONSE');
  await assertShellVersion(url, res);
  await cache.put(url, res);
}
self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // No root alias fetch: one canonical index, never a login redirect or another route.
    await provision(cache, INDEX, HTML, CORE_TIMEOUT_MS);
    await Promise.all([
      ...Array.from(OPTIONAL, ([u,t]) => provision(cache,u,t,OPTIONAL_TIMEOUT_MS).catch(()=>{})),
      ...Array.from(CDN, ([u,t]) => provision(cache,u,t,CDN_TIMEOUT_MS).catch(()=>{})),
    ]);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    // Legacy unscoped caches are deliberately not deleted: their ownership is unknown.
    await Promise.all((await caches.keys()).filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => {
  if (e.data?.type === 'SKIP_WAITING') e.waitUntil(self.skipWaiting());
});

function staticRoute(req) {
  if (req.method !== 'GET' || req.headers.has('authorization') || req.headers.has('range')) return null;
  const url = new URL(req.url);
  // Exact allowlist. Query strings, other pages, API, signed URLs and voice bypass SW.
  if (url.search || url.hash) return null;
  if (req.mode === 'navigate') {
    return (url.href === ROOT || url.href === INDEX) ? {url:INDEX,type:HTML,timeout:CORE_TIMEOUT_MS} : null;
  }
  if (OPTIONAL.has(url.href)) return {url:url.href,type:OPTIONAL.get(url.href),timeout:OPTIONAL_TIMEOUT_MS};
  if (CDN.has(url.href)) return {url:url.href,type:CDN.get(url.href),timeout:CDN_TIMEOUT_MS};
  return null;
}
self.addEventListener('fetch', e => {
  const route = staticRoute(e.request);
  if (!route) return;
  e.respondWith((async () => {
    try {
      // An evicted, unreadable or stale local shell should not lock out
      // online users. Re-fetch only this allowed static asset with the same
      // response and version checks. Never serve a mismatched cache entry.
      let cache;
      try {
        cache = await caches.open(CACHE);
        const hit = await cache.match(route.url);
        if (cacheable(hit, route.type)) {
          await assertShellVersion(route.url, hit);
          return hit;
        }
      } catch {}
      const res = await fetchPublic(route.url, route.timeout);
      if (!cacheable(res, route.type)) return new Response('Static resource unavailable', {status:503});
      await assertShellVersion(route.url, res);
      try { if (cache) await cache.put(route.url,res.clone()); } catch {} // online result remains usable
      return res;
    } catch {
      return new Response('Offline / static resource unavailable', {status:503});
    }
  })());
});
