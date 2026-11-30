const CACHE = 'erp-shell-v21-2';
const SHELL_ASSETS = ['./', './index.html', './manifest.json', './icon.svg'];
const CDN_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await Promise.all(
        SHELL_ASSETS.map(async (u) => {
          const r = await fetch(u, { cache: 'no-cache' });
          if (!r || !r.ok) throw new Error('Shell fetch failed: ' + u);
          await c.put(u, r);
        })
      );
      await Promise.all(
        CDN_ASSETS.map((u) =>
          fetch(u)
            .then((r) => (r && r.ok ? c.put(u, r) : null))
            .catch(() => {})
        )
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;
  const url = new URL(req.url);

  if (
    url.hostname.includes('supabase.co') ||
    url.pathname.includes('/voice/') ||
    url.pathname.endsWith('.mp3')
  ) {
    return;
  }

  if (url.hostname.includes('cdnjs.cloudflare.com')) {
    e.respondWith(
      caches.match(req).then((hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
      )
    );
    return;
  }

  e.respondWith(
    (async () => {
      const cached =
        (await caches.match(req, { ignoreSearch: true })) ||
        (req.mode === 'navigate' ? await caches.match('./index.html') : null);

      const netPromise = fetch(req, { cache: 'no-cache' }).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });

      if (!cached) {
        return netPromise.catch(
          () => new Response('Offline', { status: 503, statusText: 'Offline' })
        );
      }

      return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve(cached);
          }
        }, 2500);

        netPromise
          .then((res) => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              resolve(res && res.ok ? res : cached);
            }
          })
          .catch(() => {
            clearTimeout(timer);
            if (!settled) {
              settled = true;
              resolve(cached);
            }
          });
      });
    })()
  );
});
