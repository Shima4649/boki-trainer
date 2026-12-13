/* ==========================================================
   簿記トレーナー アプリ化（PWA）の共通処理
   すべてのページの <head> で <script src="…/assets/pwa.js" defer></script> として読み込む。

   - サービスワーカーを登録して、オフラインでも使えるようにする。
   - トップページと各科目のページを調べ、必要なファイル（問題ファイルを含む）をまとめて保存する。
   - Android / パソコンの Chrome では、ヘッダーに「アプリとして追加」ボタンを出す。
   - iPhone / iPad では、ホーム画面への追加方法を案内する。
   ========================================================== */
(function () {
  "use strict";
  const script = document.currentScript;
  const root = new URL("../", script.src);            // サイトのトップ（assets/ の1つ上）
  const DISMISS_KEY = "boki-trainer:ios-hint-dismissed";
  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;

  /* ---------- オフライン対応 ---------- */
  function sameSite(u) {
    try { const x = new URL(u, location.href); return x.origin === root.origin && x.pathname.startsWith(root.pathname); }
    catch (e) { return false; }
  }

  function resourcesOf(doc, pageUrl) {
    const urls = [];
    doc.querySelectorAll("script[src], link[href]").forEach(el => {
      const rel = (el.getAttribute("rel") || "").toLowerCase();
      if (el.tagName === "LINK" && !/stylesheet|manifest|icon|apple-touch-icon/.test(rel)) return;
      const u = new URL(el.getAttribute(el.tagName === "SCRIPT" ? "src" : "href"), pageUrl).href;
      if (sameSite(u)) urls.push(u);
    });
    return urls;
  }

  /* トップページ → 各科目ページ（準備中を除く）の順にたどって、保存するファイルを集める */
  async function collectUrls() {
    const urls = new Set([root.href, new URL("index.html", root).href, new URL("manifest.json", root).href]);
    const parse = html => new DOMParser().parseFromString(html, "text/html");
    const topUrl = new URL("index.html", root).href;
    const top = parse(await (await fetch(topUrl, { cache: "no-cache" })).text());
    resourcesOf(top, topUrl).forEach(u => urls.add(u));
    const pages = [...top.querySelectorAll("a.bk-subject[href]:not(.is-soon)")]
      .map(a => new URL(a.getAttribute("href"), topUrl).href).filter(sameSite);
    await Promise.all(pages.map(async p => {
      try {
        const doc = parse(await (await fetch(p, { cache: "no-cache" })).text());
        urls.add(p);
        resourcesOf(doc, p).forEach(u => urls.add(u));
      } catch (e) { /* 取れなかった科目は次回 */ }
    }));
    return [...urls].map(u => u.split("#")[0]);
  }

  function setStatus(text) {
    const footer = document.querySelector(".bk-footer");
    if (!footer) return;
    let el = document.getElementById("bk-offline-status");
    if (!el) {
      el = document.createElement("span");
      el.id = "bk-offline-status";
      el.className = "bk-offline-status";
      footer.appendChild(el);
    }
    el.textContent = text;
  }

  function showConnection() {
    document.documentElement.classList.toggle("is-offline", !navigator.onLine);
    let bar = document.getElementById("bk-offline-bar");
    if (!navigator.onLine) {
      if (!bar) {
        bar = document.createElement("div");
        bar.id = "bk-offline-bar";
        bar.className = "bk-offline-bar";
        bar.textContent = "オフラインで使用中です。学習記録はこの端末に保存されます。";
        document.body.prepend(bar);
      }
    } else if (bar) bar.remove();
  }
  window.addEventListener("online", showConnection);
  window.addEventListener("offline", showConnection);

  async function setupOffline() {
    if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;
    try {
      await navigator.serviceWorker.register(new URL("sw.js", root).href, { scope: root.pathname });
      const reg = await navigator.serviceWorker.ready;
      navigator.serviceWorker.addEventListener("message", e => {
        if (e.data && e.data.type === "precached") {
          setStatus(e.data.ok === e.data.total
            ? "オフライン対応：準備完了"
            : `オフライン対応：${e.data.ok} / ${e.data.total} ファイルを保存`);
        }
      });
      if (!navigator.onLine) return;
      const urls = await collectUrls();
      (reg.active || navigator.serviceWorker.controller).postMessage({ type: "precache", urls });
    } catch (e) { /* 対応していない環境では何もしない */ }
  }

  /* ---------- アプリとして追加 ---------- */
  let deferredPrompt = null;

  function installButton() {
    let btn = document.getElementById("bk-install");
    if (btn) return btn;
    const host = document.querySelector(".bk-header-inner");
    if (!host) return null;
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "bk-install";
    btn.className = "bk-install";
    btn.textContent = "アプリとして追加";
    btn.hidden = true;
    host.appendChild(btn);
    btn.addEventListener("click", async () => {
      if (deferredPrompt) {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice.catch(() => null);
        deferredPrompt = null;
        btn.hidden = true;
      } else {
        showIosHint(true);
      }
    });
    return btn;
  }

  /* Android / パソコンの Chrome・Edge：インストールできるときだけボタンを出す */
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredPrompt = e;
    const btn = installButton();
    if (btn) btn.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    const btn = document.getElementById("bk-install");
    if (btn) btn.hidden = true;
    deferredPrompt = null;
  });

  /* iPhone / iPad：自動のインストール案内がないので、追加方法を表示する */
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function showIosHint(force) {
    if (!isIos || isStandalone()) return;
    let dismissed = false;
    try { dismissed = localStorage.getItem(DISMISS_KEY) === "1"; } catch (e) { /* 何もしない */ }
    if (dismissed && !force) return;
    if (document.getElementById("bk-ios-hint")) return;
    const box = document.createElement("div");
    box.id = "bk-ios-hint";
    box.className = "bk-ios-hint";
    box.innerHTML = `<strong>ホーム画面に追加するには</strong><br>
      画面の共有ボタン（□に↑のマーク）をタップし、「ホーム画面に追加」を選んでください。
      <button type="button" class="bk-ios-hint-close" aria-label="閉じる">×</button>`;
    box.querySelector("button").addEventListener("click", () => {
      try { localStorage.setItem(DISMISS_KEY, "1"); } catch (e) { /* 何もしない */ }
      box.remove();
    });
    document.body.appendChild(box);
  }

  function init() {
    showConnection();
    setupOffline();
    if (deferredPrompt) { const b = installButton(); if (b) b.hidden = false; }
    if (isIos && !isStandalone()) {
      const btn = installButton();
      if (btn) btn.hidden = false;
      showIosHint(false);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
