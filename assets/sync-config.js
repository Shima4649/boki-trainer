/* ==========================================================
   自動同期に使う Firebase の設定（手順は SYNC.md）
   Firebase コンソールに表示される firebaseConfig の値を書く。null の間は、自動同期の欄を表示しない。
   ここに書く値は公開されてもよい識別子。記録を守るのは、ログインと firestore.rules のルール。
   サービスアカウントの秘密鍵（private_key）は、絶対に書かない。
   ========================================================== */
window.BOKI_FIREBASE = {
  apiKey: "AIzaSyBx7eY18QE2lrBHV3Zg3bYfnd6pipk30ZE",
  authDomain: "boki-trainer-297c8.firebaseapp.com",
  projectId: "boki-trainer-297c8",
  appId: "1:137847544389:web:d219df36328e1142a0a12c"
};
