/* ==========================================================
   簿記トレーナー アプリ化（PWA）とオフライン対応
   全ページの <head> で defer で読み込みます。
   ========================================================== */
(() => {
  "use strict";
  const TOP = new URL("../", document.currentScript.src).href; // サイトのトップ（assets/ の1つ上）
  // 「記録を書き出す」の対象（boki-trainer:）に入らないよう、別の接頭辞にする
  const GUIDE_KEY = "boki-pwa:ios-guide-closed";

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    e.className = cls;
    if (text) e.textContent = text;
    return e;
  };

  /* ---------- オフラインの帯 ---------- */
  const band = el("div", "bk-offline", "オフラインで使用中です。学習記録はこの端末に保存されます。");
  band.setAttribute("role", "status");
  const updateBand = () => { band.hidden = navigator.onLine; };
  updateBand();
  document.body.prepend(band);
  window.addEventListener("online", updateBand);
  window.addEventListener("offline", updateBand);

  /* ---------- アプリとして追加 ---------- */
  const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
  // iPad は Mac と名乗るため、タッチ対応かどうかで見分ける
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let button = null;

  function showButton(onClick) {
    const inner = document.querySelector(".bk-header-inner");
    if (!inner) return;
    if (button) button.remove();
    button = el("button", "bk-install", "アプリとして追加");
    button.type = "button";
    button.addEventListener("click", onClick);
    const h1 = inner.querySelector("h1");
    if (h1) h1.after(button); else inner.append(button);
  }
  function hideButton() {
    if (button) button.remove();
    button = null;
  }

  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault();
    showButton(async () => {
      hideButton(); // 確認の表示は1回しか使えない。取り消した場合はブラウザが再び知らせてくる
      event.prompt();
      await event.userChoice;
    });
  });
  window.addEventListener("appinstalled", hideButton);

  function showGuide() {
    if (document.querySelector(".bk-ios-guide")) return;
    const guide = el("div", "bk-ios-guide");
    guide.setAttribute("role", "dialog");
    guide.setAttribute("aria-label", "ホーム画面に追加する方法");
    const body = el("div", "bk-ios-guide-body");
    body.append(
      el("strong", "", "アプリとして追加できます"),
      el("p", "", "共有ボタン →「ホーム画面に追加」"),
      el("p", "bk-sub", "これまでの学習記録は「設定・記録」で書き出し、追加したアプリで読み込んでください。"));
    const close = el("button", "bk-ios-guide-close", "閉じる");
    close.type = "button";
    close.addEventListener("click", () => {
      guide.remove();
      try { localStorage.setItem(GUIDE_KEY, "1"); } catch (e) { /* 保存できない環境では何もしない */ }
    });
    guide.append(body, close);
    document.body.append(guide);
  }
  if (isIOS && !standalone) {
    showButton(showGuide);
    let closed = null;
    try { closed = localStorage.getItem(GUIDE_KEY); } catch (e) { /* 読めない環境では表示する */ }
    if (!closed) showGuide();
  }

  /* ---------- オフライン用の保存 ---------- */
  if (!("serviceWorker" in navigator) || !/^https?:$/.test(location.protocol)) return;

  async function fetchPage(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status + " " + url);
    return new DOMParser().parseFromString(await res.text(), "text/html");
  }
  /* ページが読み込むファイルを集める */
  function filesOf(doc, pageUrl) {
    const list = [pageUrl];
    doc.querySelectorAll('script[src], link[rel~="stylesheet"], link[rel~="manifest"], link[rel~="icon"], link[rel="apple-touch-icon"]')
      .forEach(e => list.push(new URL(e.getAttribute("src") || e.getAttribute("href"), pageUrl).href));
    return list;
  }
  async function collect() {
    const top = await fetchPage(TOP);
    const pages = [...top.querySelectorAll("a.bk-subject:not(.is-soon)")]
      .map(a => new URL(a.getAttribute("href"), TOP).href);
    const lists = await Promise.all(pages.map(async url => filesOf(await fetchPage(url), url)));
    return [...new Set([...filesOf(top, TOP), ...lists.flat()])];
  }
  function showReady() {
    const footer = document.querySelector(".bk-footer");
    if (footer && !footer.querySelector(".bk-ready")) footer.append(el("span", "bk-ready", "オフライン対応：準備完了"));
  }

  navigator.serviceWorker.addEventListener("message", event => {
    const msg = event.data || {};
    if (msg.type === "precached" && msg.total > 0 && msg.ok === msg.total) showReady();
  });
  (async () => {
    try {
      await navigator.serviceWorker.register(TOP + "sw.js", { scope: TOP });
      const reg = await navigator.serviceWorker.ready;
      reg.active.postMessage({ type: "precache", urls: await collect() });
    } catch (e) {
      console.warn("オフライン用の保存ができませんでした", e); // 通常の利用には影響しない
    }
  })();
})();
