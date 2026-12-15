/* ==========================================================
   簿記トレーナー 学習記録の自動同期（Firebase）
   科目ページで engine.js のあとに読み込む。手順は SYNC.md を参照。

   - 主となる記録は localStorage。Firebase は端末どうしの受け渡しにだけ使うので、
     オフラインのときや SDK を読み込めないときも、学習はこれまでどおり動く。
   - 同期するのは、学習記録（srs:科目）と設定だけ。入力途中の解答と個人用の問題ファイルは送らない。
   - 丸ごと上書きせず、問題ごとに新しいほうを残す（統合の処理は engine.js の Boki.records）。
   ========================================================== */
(() => {
  "use strict";
  const config = window.BOKI_FIREBASE;
  if (!config || !/^https?:$/.test(location.protocol)) return;

  const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
  const PUSH_DELAY = 5000;      // 記録が変わってから送るまでの待ち時間（続けて評価したときに1回にまとめる）
  const RECHECK = 60000;        // 画面に戻ったとき、前回の同期からこれ以上たっていれば確認する
  const UID_KEY = "boki-sync:uid"; // この端末で同期中のアカウント。学習記録の書き出しに含めないため接頭辞を分ける
  const MESSAGES = {
    "permission-denied": "読み書きが許可されていません。Firestore のルール（firestore.rules）を確認してください。",
    "auth/unauthorized-domain": "このサイトのドメインが、Firebase の承認済みドメインに登録されていません。",
    "auth/operation-not-allowed": "Firebase で Google ログインが有効になっていません。",
    "auth/popup-blocked": "ログイン画面がブロックされました。ポップアップを許可して、もう一度押してください。",
    "auth/network-request-failed": "通信できませんでした。",
    "resource-exhausted": "今日の無料枠を使い切りました。明日、自動で再開します。"
  };

  const st = { sdk: null, user: undefined, lastSync: 0, error: "", busy: false, again: false, timer: null };

  const stored = () => { try { return localStorage.getItem(UID_KEY); } catch (e) { return null; } };
  const remember = uid => {
    try { uid ? localStorage.setItem(UID_KEY, uid) : localStorage.removeItem(UID_KEY); } catch (e) { /* 何もしない */ }
  };
  function fail(e) {
    const code = String((e && e.code) || "");
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return;
    st.error = MESSAGES[code] || `同期できませんでした${code ? `（${code}）` : ""}。次の機会に自動でやり直します。`;
    console.warn("自動同期", e);
  }

  /* ---------- Firebase の準備（使うときだけ読み込む） ---------- */
  let loading = null;
  function loadSdk() {
    if (!loading) loading = (async () => {
      const [app, auth, store] = await Promise.all(
        ["app", "auth", "firestore-lite"].map(n => import(`${SDK}firebase-${n}.js`)));
      const fb = app.initializeApp(config);
      st.sdk = { auth, fs: store, a: auth.getAuth(fb), db: store.getFirestore(fb) };
      auth.onAuthStateChanged(st.sdk.a, onUser);
    })().catch(e => { loading = null; fail(e); draw(); });
    return loading;
  }

  async function onUser(user) {
    const before = stored();
    if (user && before && before !== user.uid &&
        !confirm("前に同期していたアカウントと違います。この端末の学習記録を、今のアカウントの記録に統合しますか？")) {
      await st.sdk.auth.signOut(st.sdk.a);
      return;
    }
    st.user = user;
    if (user) { remember(user.uid); sync(); }
    draw();
  }

  /* ---------- 同期 ---------- */
  function later() {
    if (!st.user) return;
    clearTimeout(st.timer);
    st.timer = setTimeout(sync, PUSH_DELAY);
  }

  async function sync() {
    clearTimeout(st.timer);
    st.timer = null;
    if (!st.user || !navigator.onLine) { draw(); return; }
    if (st.busy) { st.again = true; return; }
    st.busy = true; st.again = false; st.error = "";
    draw();
    const { fs, db } = st.sdk, uid = st.user.uid, rec = Boki.records;
    const refs = {
      srs: fs.doc(db, "users", uid, "records", "srs-" + rec.subject()),
      settings: fs.doc(db, "users", uid, "records", "settings")
    };
    try {
      // 読み取りから書き込みまでをひとまとめにし、2台が同時に送っても片方が消えないようにする
      const merged = await fs.runTransaction(db, async tx => {
        const remote = {};
        for (const k of ["srs", "settings"]) {
          const snap = await tx.get(refs[k]);
          remote[k] = snap.exists() ? JSON.parse(snap.data().json) : null;
        }
        const out = rec.merge(rec.read(), remote);
        for (const k of ["srs", "settings"]) {
          if (out[k] && !rec.same(out[k], remote[k])) {
            tx.set(refs[k], { v: 1, json: JSON.stringify(out[k]), updatedAt: Date.now() });
          }
        }
        return out;
      });
      if (!st.user || st.user.uid !== uid) return; // 通信中にログアウトした
      rec.apply(merged); // 通信中に付けた評価も残るよう、今の記録に統合する
      st.lastSync = Date.now();
      const now = rec.read();
      if (!rec.same(now.srs, merged.srs) || !rec.same(now.settings, merged.settings)) later();
    } catch (e) {
      fail(e);
    } finally {
      st.busy = false;
      draw();
      if (st.again) sync();
    }
  }

  document.addEventListener("boki:records", later);
  window.addEventListener("online", () => { if (stored()) st.sdk ? sync() : loadSdk(); });
  window.addEventListener("offline", draw);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { if (st.timer) sync(); }            // 閉じる前に、待っている分を送る
    else if (Date.now() - st.lastSync > RECHECK) sync();      // 別の端末で進めた分を受け取る
  });

  /* ---------- 設定画面の欄 ---------- */
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  function button(label, primary, onClick, disabled) {
    const b = el("button", "bk-btn" + (primary ? " is-primary" : ""), label);
    b.type = "button";
    b.disabled = !!disabled;
    b.addEventListener("click", onClick);
    return b;
  }
  function statusText() {
    if (!navigator.onLine) return "オフラインです。学習記録はこの端末に保存され、つながったときに同期します。";
    if (st.error) return st.error;
    if (!st.user) return st.sdk ? "" : "準備しています…";
    if (st.busy) return "同期しています…";
    if (!st.lastSync) return "";
    const d = new Date(st.lastSync);
    return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")} に同期しました。`;
  }
  function draw() {
    const box = document.getElementById("bk-sync");
    if (!box) return;
    const card = el("section", "bk-card"), head = el("div", "bk-qhead"), acts = el("div", "bk-actions");
    head.append(el("span", "bk-qtitle", "自動同期"), el("span", "bk-tag", st.user ? "使用中" : "未使用"));
    card.append(head);
    if (st.user) {
      card.append(el("p", "", `${st.user.email || "Google アカウント"} で同期しています。`));
      acts.append(
        button("今すぐ同期", true, sync, st.busy),
        button("ログアウト", false, async () => {
          if (st.timer) await sync();
          await st.sdk.auth.signOut(st.sdk.a);
          st.error = "";
          draw();
        }));
    } else {
      card.append(el("p", "", "パソコンとスマホで同じ Google アカウントにログインすると、学習記録と設定が自動でそろいます。"));
      acts.append(button("Google でログイン", true, () => {
        st.error = "";
        // ログイン画面がブロックされないよう、押した直後に開く
        st.sdk.auth.signInWithPopup(st.sdk.a, new st.sdk.auth.GoogleAuthProvider()).catch(e => { fail(e); draw(); });
      }, !st.sdk || !navigator.onLine));
    }
    const status = el("span", "bk-sub", statusText());
    status.setAttribute("role", "status");
    acts.append(status);
    card.append(acts, el("p", "bk-sub",
      "同期するのは、開いている科目の学習記録と設定です。入力途中の解答と個人用の問題ファイルは送りません。ログアウトしても、この端末の記録は残ります。"));
    box.replaceChildren(card);
  }
  document.addEventListener("boki:settings", () => {
    if (!st.sdk && navigator.onLine) loadSdk();
    draw();
  });
  document.addEventListener("boki:ready", () => {
    // 同期を使っている端末だけ、ページを開いたときに Firebase を読み込む
    if (stored() && navigator.onLine) loadSdk();
  });
})();
