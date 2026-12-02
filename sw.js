const CACHE = 'erp-shell-v22-2';
const FAST_FALLBACK_MS = 4500;
const CDN_TIMEOUT_MS = 12000;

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
      // ዋናው የመተግበሪያ ቅርፊት ሙሉ በሙሉ ካልወረደ አሮጌውን የሚሠራ ካሽ እንዳያጠፋ ግዴታ ያደርጋል
      await Promise.all(
        SHELL_ASSETS.map(async (u) => {
          const res = await fetch(u, { cache: 'no-store' });
          if (!res || !res.ok) throw new Error(`SHELL_FETCH_FAILED:${u}`);
          await cache.put(u, res);
        })
      );
      // የፒዲኤፍ ላይብረሪዎች ኔትወርክ ቢዘገይም መጫኑን አያስቆሙም
      await Promise.all(
        CDN_ASSETS.map((u) =>
          fetchWithTimeout(u, {}, CDN_TIMEOUT_MS)
            .then((r) => (r && r.ok ? cache.put(u, r) : null))
            .catch(() => {})
        )
      );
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

  // Supabase API እና የአማርኛ ድምፅ ፋይሎች በቀጥታ እንዲያልፉ (በ IndexedDB ስለሚቀመጡ)
  if (url.hostname.includes('supabase.co') || url.pathname.includes('/voice/')) {
    return;
  }

  // html2canvas እና jsPDF — Cache-First
  if (url.hostname === 'cdnjs.cloudflare.com') {
    e.respondWith(
      caches.match(req).then((hit) =>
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

  // ከራሱ ዶሜይን ውጭ ያሉ ማንኛውንም ጥያቄዎች ካሽ አታድርግ
  if (url.origin !== self.location.origin) return;

  // Network-First with Non-Aborting Fallback: በዝግተኛ 3G ላይ ካሽ ፈጥኖ ያሳያል፤ ከበስተጀርባ አዲሱን እትም ያድሳል
  e.respondWith(
    (async () => {
      const netPromise = fetch(req, { cache: 'no-store' }).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });

      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) {
        let timer;
        const raced = await Promise.race([
          netPromise.catch(() => null),
          new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), FAST_FALLBACK_MS);
          }),
        ]);
        clearTimeout(timer);
        if (raced && raced.ok) return raced;
        e.waitUntil(netPromise.catch(() => {}));
        return cached;
      }

      try {
        const res = await netPromise;
        if (res) return res;
      } catch {}

      if (req.mode === 'navigate') {
        const fallback = await caches.match('./index.html');
        if (fallback) return fallback;
      }
      return new Response('Offline', { status: 503, statusText: 'Offline' });
    })()
  );
});
