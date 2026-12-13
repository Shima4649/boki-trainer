/* ==========================================================
   簿記トレーナー サービスワーカー（オフライン対応）
   ・同じサイトのファイルはネットワーク優先。つながらないときは保存済みの版を返す。
   ・科目ページと問題ファイルは assets/pwa.js が集めて precache を依頼するので、
     問題を追加してもこのファイルを直す必要はない。
   ・保存方式を変えたときだけ CACHE_NAME の番号を上げる。
   ========================================================== */
const CACHE_PREFIX = "boki-trainer-";
const CACHE_NAME = CACHE_PREFIX + "v1";
const TIMEOUT_MS = 4000;
const CORE = [
  "./",
  "manifest.json",
  "assets/style.css",
  "assets/engine.js",
  "assets/pwa.js",
  "assets/icons/icon-192.png",
  "assets/icons/icon-512.png",
  "assets/icons/icon-maskable-192.png",
  "assets/icons/icon-maskable-512.png",
  "assets/icons/apple-touch-icon.png",
  "assets/icons/favicon-32.png"
];

/* 保存するときの名前。クエリと # を除き、「/index.html」は「/」にそろえる */
function keyOf(url) {
  const u = new URL(url, self.registration.scope);
  return u.origin + u.pathname.replace(/\/index\.html$/, "/");
}
const inScope = url => new URL(url, self.registration.scope).href.startsWith(self.registration.scope);

async function save(url, res) {
  if (res.status !== 200 || res.type !== "basic") return;
  // 転送された応答はページの表示に使えないため、作り直してから保存する
  const copy = res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res;
  await (await caches.open(CACHE_NAME)).put(keyOf(url), copy);
}
async function saved(url) {
  return (await caches.open(CACHE_NAME)).match(keyOf(url));
}
/* no-cache：ブラウザの古い控えを使わず、更新がないかをサーバーに確かめる */
async function fetchAndSave(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(res.status + " " + url);
  await save(url, res);
}

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(Promise.all(CORE.map(p => fetchAndSave(new URL(p, self.registration.scope).href))));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith(CACHE_PREFIX) && n !== CACHE_NAME).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

function offlineResponse() {
  return new Response(
    `<!DOCTYPE html><html lang="ja"><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>オフライン</title>
<p>オフラインのため表示できません</p>`,
    { status: 503, headers: { "Content-Type": "text/html; charset=UTF-8" } });
}

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || !inScope(req.url)) return;

  // ページの表示（navigate）は設定を上書きできないブラウザがあるため、URL から取り直す
  const network = req.mode === "navigate"
    ? fetch(req.url, { cache: "no-cache", redirect: "manual" })
    : fetch(req, { cache: "no-cache" });
  // 先に保存済みの版を返した場合も、裏で更新を保存する
  event.waitUntil(network.then(res => save(req.url, res.clone())).catch(() => {}));

  event.respondWith((async () => {
    let timer;
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, TIMEOUT_MS); });
    try {
      const res = await Promise.race([network, timeout]);
      if (res) return res;
      return (await saved(req.url)) || await network; // 4秒たっても返事がない
    } catch (e) {
      return (await saved(req.url)) || offlineResponse();
    } finally {
      clearTimeout(timer);
    }
  })());
});

/* pwa.js から {type:"precache", urls} を受け取り、まとめて保存する */
self.addEventListener("message", event => {
  const msg = event.data || {};
  if (msg.type !== "precache" || !Array.isArray(msg.urls)) return;
  event.waitUntil((async () => {
    const urls = msg.urls.filter(inScope);
    const results = await Promise.all(urls.map(async url => {
      try { await fetchAndSave(url); return true; }
      catch (e) { return !!(await saved(url)); } // 取得できなくても、保存済みなら使える
    }));
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    clients.forEach(c => c.postMessage({ type: "precached", ok: results.filter(Boolean).length, total: urls.length }));
  })());
});
