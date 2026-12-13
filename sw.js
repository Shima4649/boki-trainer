/* ==========================================================
   簿記トレーナー サービスワーカー（オフライン対応）

   - オンライン時はネットから最新版を読み込み、同時に保存する（ネットワーク優先）。
   - オフライン時や通信が遅いときは、保存しておいた版を表示する。
   - assets/pwa.js が全科目のページと問題ファイルを調べて保存を依頼するので、
     問題ファイルを追加してもこのファイルを直す必要はない。
   - 保存方式を変えたときだけ CACHE_NAME の番号を上げる（古い保存は自動で消える）。
   ========================================================== */
const CACHE_NAME = "boki-trainer-v1";
const NETWORK_TIMEOUT_MS = 4000;

/* 最初に必ず保存しておくファイル */
const CORE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./assets/style.css",
  "./assets/engine.js",
  "./assets/pwa.js",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-192.png",
  "./assets/icons/icon-maskable-512.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-32.png"
];

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(cache =>
    Promise.all(CORE.map(u => cache.add(u).catch(() => null)))));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith("boki-trainer-") && k !== CACHE_NAME).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* 保存済みの版を探す（クエリやハッシュ、末尾の index.html の有無の違いは無視） */
async function fromCache(request) {
  const cache = await caches.open(CACHE_NAME);
  let res = await cache.match(request, { ignoreSearch: true });
  if (res) return res;
  const url = new URL(request.url);
  if (url.pathname.endsWith("/")) res = await cache.match(url.origin + url.pathname + "index.html");
  else if (url.pathname.endsWith("/index.html")) res = await cache.match(url.origin + url.pathname.replace(/index\.html$/, ""));
  return res || null;
}

async function saveCopy(request, response) {
  if (!response || !response.ok || response.type !== "basic") return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
}

/* ネットワーク優先。時間がかかるときは保存済みの版を先に返し、裏で最新版を保存する */
async function networkFirst(event) {
  const request = event.request;
  const network = fetch(request).then(async res => { await saveCopy(request, res); return res; });
  event.waitUntil(network.catch(() => null));
  const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_TIMEOUT_MS, null));
  try {
    const fast = await Promise.race([network, timeout]);
    if (fast) return fast;
  } catch (e) { /* オフライン */ }
  const cached = await fromCache(request);
  if (cached) return cached;
  try { return await network; } catch (e) { /* オフラインで保存もない */ }
  if (request.mode === "navigate") {
    const home = await fromCache(new Request(new URL("./index.html", self.registration.scope)));
    if (home) return home;
  }
  return new Response("オフラインのため表示できません。一度オンラインで開いてください。",
    { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(networkFirst(event));
});

/* pwa.js から「これらを保存して」と頼まれたとき */
self.addEventListener("message", event => {
  const data = event.data || {};
  if (data.type !== "precache" || !Array.isArray(data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    let ok = 0;
    await Promise.all(data.urls.map(async u => {
      try {
        const res = await fetch(u, { cache: "no-cache" });
        if (res.ok) { await cache.put(u, res); ok++; }
      } catch (e) { /* 取れなかったものは次回 */ }
    }));
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(c => c.postMessage({ type: "precached", ok, total: data.urls.length }));
  })());
});
