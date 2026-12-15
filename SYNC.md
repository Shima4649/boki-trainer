# 自動同期の設定手順（Firebase）

パソコンとスマホの学習記録を自動でそろえるための、最初の1回だけの設定です。
個人で使う量なら、無料の Spark プランで足ります。支払い方法の登録は不要です。

## 1. プロジェクトを作る
1. [Firebase コンソール](https://console.firebase.google.com/) に、同期に使う Google アカウントでログインする。
2. 「プロジェクトを作成」を押し、名前（例：`boki-trainer`）を付ける。Google アナリティクスは不要。

## 2. Google ログインを有効にする
1. 「Authentication」→「始める」→「Sign-in method」で「Google」を選び、有効にして保存する。
2. 「Authentication」→「設定」→「承認済みドメイン」に、公開サイトのドメイン（例：`shima4649.github.io`）を追加する。

## 3. データベースを作る
1. 「Firestore Database」→「データベースを作成」。データベース ID は `(default)` のまま、場所は `asia-northeast1`（東京）、「本番環境モード」で作る。
2. 「ルール」タブの中身を、[firestore.rules](firestore.rules) の内容にすべて置き換えて「公開」を押す。

## 4. 設定値をサイトに書く
1. 「プロジェクトの設定」→「全般」→「マイアプリ」で、ウェブアプリ（`</>`）を追加する。Firebase Hosting は不要。
2. 表示された `firebaseConfig` の `apiKey`・`authDomain`・`projectId`・`appId` を [assets/sync-config.js](assets/sync-config.js) に書き、公開する。

これらの値は公開されてもよい識別子です。記録は、ログインと `firestore.rules` で守ります。
GitHub から「Google API キーが見つかった」という通知が届くことがありますが、この値については想定どおりです。
**サービスアカウントの秘密鍵（`private_key` を含む JSON）は、絶対にリポジトリに入れないでください。**

## 5. 各端末でログインする
科目ページの「設定・記録」→「自動同期」→「Google でログイン」を押す。パソコンとスマホで同じアカウントを使う。

## 任意：自分のアカウントだけに限る
上のルールでは、ほかの人がログインしても、読み書きできるのはその人自身の記録だけです。
自分以外の利用も止めたいときは、Firebase コンソールの「Authentication」→「ユーザー」で自分の「ユーザー UID」を確かめ、
コンソールのルールの `request.auth.uid == uid` の次の行に `&& uid == '自分のUID'` を加えます。
