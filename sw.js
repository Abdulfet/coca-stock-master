const CACHE = 'erp-shell-v22-0';
const NETWORK_TIMEOUT_MS = 4000;
const SHELL_ASSETS = [
  './',
  './index.html',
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

function fetchWithTimeout(req, init, timeoutMs = NETWORK_TIMEOUT_MS) {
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
    caches.open(CACHE).then((c) =>
      Promise.all([
        ...SHELL_ASSETS.map((u) =>
          fetch(u, { cache: 'no-store' })
            .then((r) => (r && r.ok ? c.put(u, r) : null))
            .catch(() => {})
        ),
        ...CDN_ASSETS.map((u) =>
          fetch(u)
            .then((r) => (r && r.ok ? c.put(u, r) : null))
            .catch(() => {})
        ),
      ])
    )
  );
  self.skipWaiting();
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
  if (
    req.method !== 'GET' ||
    !req.url.startsWith('http') ||
    req.url.includes('supabase.co') ||
    req.url.includes('/voice/')
  ) {
    return;
  }

  // Cache-first for static PDF/Canvas CDN libraries
  if (req.url.includes('cdnjs.cloudflare.com')) {
    e.respondWith(
      caches.match(req).then((hit) =>
        hit ||
        fetchWithTimeout(req, {}, 10000)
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

  // Network-first with 4s timeout fallback for app shell
  e.respondWith(
    fetchWithTimeout(req, { cache: 'no-store' }, NETWORK_TIMEOUT_MS)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(req, { ignoreSearch: true });
        if (hit) return hit;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('./index.html');
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});
