// 인터넷이 없어도 앱이 열리게 해요. 인터넷이 되면 항상 새 파일을 받아요.
const CACHE = 'sermon-listen-v7';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'text.js', 'files.js', 'mp3.js', 'tts.js', 'db.js', 'version.js', 'update.js',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  // cache: 'reload'는 브라우저가 10분 보관해 둔 옛 파일을 건너뛰어요.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('sermon-listen-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  if (e.request.cache === 'no-store') return; // 새 버전 확인은 저장본을 건드리지 않아요
  // cache: 'no-cache'는 보관해 둔 것을 쓰기 전에 새 파일이 있는지 꼭 물어봐요.
  e.respondWith(fetch(e.request, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    })
    .catch(() => caches.match(e.request)));
});
