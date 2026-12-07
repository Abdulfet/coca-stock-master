const CACHE = 'erp-shell-v23-17';
const FAST_FALLBACK_MS = 4500;
const CORE_TIMEOUT_MS = 10000;
const OPTIONAL_TIMEOUT_MS = 6000;
const CDN_TIMEOUT_MS = 12000;
const NET_TIMEOUT_MS = 15000;

const OPTIONAL_SHELL_ASSETS = [
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
];

const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
];

function fetchWithTimeout(req, init, timeoutMs) {
  return new Promise((resolve, reject) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort();
      reject(new Error('SW_TIMEOUT'));
    }, timeoutMs);

    fetch(req, { ...(init || {}), signal: ctrl.signal })
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const indexRes = await fetchWithTimeout('./index.html', { cache: 'no-store' }, CORE_TIMEOUT_MS);
      if (!indexRes || !indexRes.ok) throw new Error('SHELL_FETCH_FAILED:./index.html');
      await cache.put('./index.html', indexRes.clone());

      try {
        const rootRes = await fetchWithTimeout('./', { cache: 'no-store' }, CORE_TIMEOUT_MS);
        if (rootRes && rootRes.ok) {
          await cache.put('./', rootRes);
        } else {
          await cache.put('./', indexRes.clone());
        }
      } catch {
        await cache.put('./', indexRes.clone());
      }

      await Promise.all([
        ...OPTIONAL_SHELL_ASSETS.map((u) =>
          fetchWithTimeout(u, { cache: 'no-store' }, OPTIONAL_TIMEOUT_MS)
            .then((r) => (r && r.ok ? cache.put(u, r) : null))
            .catch(() => {})
        ),
        ...CDN_ASSETS.map((u) =>
          fetchWithTimeout(u, {}, CDN_TIMEOUT_MS)
            .then((r) => (r && r.ok ? cache.put(u, r) : null))
            .catch(() => {})
        ),
      ]);

      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (
    url.hostname.includes('supabase.co') ||
    url.pathname.includes('/voice/') ||
    url.pathname.endsWith('/sw.js')
  ) {
    return;
  }

  if (url.hostname === 'cdnjs.cloudflare.com') {
    e.respondWith(
      caches.open(CACHE).then((c) => c.match(req)).then((hit) =>
        hit ||
        fetchWithTimeout(req, {}, CDN_TIMEOUT_MS)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => new Response('', { status: 503, statusText: 'Offline' }))
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Start network fetch and register waitUntil synchronously (100% Safari/iOS spec-compliant)
  const netPromise = fetchWithTimeout(req, { cache: 'no-store' }, NET_TIMEOUT_MS)
    .then((res) => {
      if (res && res.ok && res.type !== 'opaque') {
        const copy = res.clone();
        const cacheKey = req.mode === 'navigate' ? './index.html' : req;
        caches.open(CACHE).then((c) => c.put(cacheKey, copy)).catch(() => {});
      }
      return res;
    })
    .catch(() => null);

  try { e.waitUntil(netPromise); } catch {}

  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true });
      if (cached) {
        let timer;
        const raced = await Promise.race([
          netPromise,
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), FAST_FALLBACK_MS);
          }),
        ]);
        clearTimeout(timer);
        if (raced && raced.ok) return raced;
        return cached;
      }

      const res = await netPromise;
      if (res) return res;

      if (req.mode === 'navigate') {
        const fallback = await cache.match('./index.html');
        if (fallback) return fallback;
      }
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    })()
  );
});
