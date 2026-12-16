/* MYcete service worker: keeps the whole app on the phone so it works with no signal. */
const VERSION = 'mycete-v7';
const CORE = [
  './', 'index.html', 'styles.css', 'skins.css', 'fonts/orbitron-800.woff2', 'app.js', 'manifest.webmanifest', 'data/species.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'vendor/ort/ort.wasm.min.js', 'vendor/lottie/lottie_light.min.js', 'emoji/emoji.json', 'intro/intro.mp4', 'vendor/ort/ort-wasm-simd-threaded.mjs', 'vendor/ort/ort-wasm-simd-threaded.wasm',
];
const MODEL = ['model/model_info.json', 'model/labels.json', 'model/mycete.onnx'];   // optional until training is done

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await cache.addAll(CORE);
    for (const url of MODEL) {                  // don't fail install if the model isn't there yet
      try { const r = await fetch(url, { cache: 'reload' }); if (r.ok) await cache.put(url, r); } catch {}
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const hadOld = keys.some((k) => k !== VERSION);
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
    if (hadOld) (await self.clients.matchAll()).forEach((c) => c.postMessage('updated'));
  })());
});

// Cache first (instant and offline); anything not cached yet is fetched and kept.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    const range = req.headers.get('range');
    if (hit && range) {                         // video players ask for byte ranges; Safari insists on a proper answer
      const buf = await hit.arrayBuffer(), m = /bytes=(\d*)-(\d*)/.exec(range) || [];
      const size = buf.byteLength, start = m[1] ? +m[1] : 0, end = m[2] ? Math.min(+m[2], size - 1) : size - 1;
      return new Response(buf.slice(start, end + 1), { status: 206, headers: {
        'Content-Type': hit.headers.get('Content-Type') || 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${size}`,
        'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' } });
    }
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    } catch {
      if (req.mode === 'navigate') return (await cache.match('index.html')) || Response.error();
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});
