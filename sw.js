const CACHE = 'ts-v3';
const ASSETS = [
  './', './index.html', './style.css', './style2.css',
  './store.js', './prompts.js', './api.js', './engine.js', './trends.js', './check.js', './app.js',
  './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(ASSETS.map(u =>
        fetch(u, { cache: 'reload' })
          .then(r => (r && r.ok && r.status === 200) ? c.put(u, r.clone()) : null)
          .catch(() => null)
      )))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;   // API 请求不经过缓存

  e.respondWith((async () => {
    try {
      const r = await fetch(e.request);
      // 只缓存真正成功的响应，空响应/404/500 一律不写缓存
      if (r && r.ok && r.status === 200) {
        const len = +r.headers.get('content-length') || -1;
        if (len !== 0) {
          const cp = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, cp)).catch(() => {});
        }
      }
      return r;
    } catch (err) {
      const m = await caches.match(e.request);
      if (m) return m;
      if (e.request.mode === 'navigate') {
        const idx = await caches.match('./index.html');
        if (idx) return idx;
      }
      return new Response('离线状态下没有缓存到该文件', { status: 504, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});

// 允许页面主动要求清空缓存
self.addEventListener('message', e => {
  if (e.data === 'clear-cache') {
    e.waitUntil(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))));
  }
});
