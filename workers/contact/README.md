# biliotech-contact

`biliotech.com` のお問い合わせフォームを受け付ける Worker です。ページ本体は Cloudflare Pages の静的サイトのままで、`POST /api/contact` だけが Pages Function からこの Worker に渡されます。

個人情報は KV やデータベースに書きません。ログに出すのは結果コードだけです。宛先メールアドレスはソースにも設定ファイルにも書きません。

## 初回だけ: Email Sending のドメイン登録

送信元は `contact-form@biliotech.com` です。このアドレスから送るには、Cloudflare の Email Sending で `biliotech.com` を登録します。ゾーンの DNS が Cloudflare にある必要があります。

1. ダッシュボードの Compute > Email Service > Email Sending を開く。
2. Onboard Domain で `biliotech.com` を選ぶ。
3. 案内された DNS レコードを入れる。
   - `cf-bounce.biliotech.com` の MX
   - `cf-bounce.biliotech.com` の SPF（TXT）
   - `cf-bounce._domainkey.biliotech.com` の DKIM（TXT）
   - `_dmarc.biliotech.com` の DMARC（TXT）。既にある場合は足さない。
4. 反映を待つ。多くの場合は 5〜15 分、長いときは 24 時間ほどかかる。

ドメイン登録が終わる前は、Workers の無料プランでは確認済みの宛先にしか送れません。その状態で送ると `E_RECIPIENT_PLAN_RESTRICTED` または `E_SENDER_DOMAIN_NOT_AVAILABLE` になり、フォームは汎用のエラー画面へ戻ります。

## デプロイ

このディレクトリで実行します。公開用の URL は付けていません（`workers_dev` は false、ルートもありません）。Pages のサービスバインディングからだけ呼び出します。

```sh
cd workers/contact
npm ci
npx wrangler deploy
```

設定の確認だけなら、認証なしで次を実行できます。

```sh
npx wrangler deploy --dry-run
```

### シークレット

値はコマンドの引数にせず、プロンプトに入力します。

```sh
npx wrangler secret put CONTACT_TO_EMAIL
npx wrangler secret put TURNSTILE_SECRET_KEY
```

- `CONTACT_TO_EMAIL` は届けるメールボックスのアドレスです。
- `TURNSTILE_SECRET_KEY` は Turnstile のシークレットキーです。Pages には置きません。

送信元 `contact-form@biliotech.com` は `wrangler.jsonc` の `vars.CONTACT_FROM_EMAIL` と `allowed_sender_addresses` にあります。宛先の許可リストは設定していません。

## Pages 側

Pages プロジェクト `biliotech` の Settings > Functions > Service bindings に、次を追加します。

| 項目 | 値 |
| --- | --- |
| Variable name | `CONTACT` |
| Service | `biliotech-contact` |
| Environment | Production |

Preview ではオリジン確認（`Origin` が `https://biliotech.com` であること）に通らないため、フォーム送信は失敗します。これは意図した動作です。

このリポジトリに Pages 用の `wrangler.toml` は置いていません。置くとダッシュボードの設定が上書きされるためです。バインディングはダッシュボードで追加してください。

ビルド環境変数 `PUBLIC_TURNSTILE_SITE_KEY` に、Turnstile のサイトキー（公開キー）を設定してから Pages を再ビルドします。未設定のときはフォームの代わりに「準備中」と表示します。シークレットキーはここには置かないでください。

Turnstile ウィジェットのホスト名は `biliotech.com`、アクションは `contact` です。

`functions/api/contact.ts` が `POST /api/contact` を Worker へ中継します。POST 以外は 405 を返します。

`functions/_middleware.ts` は本番用ホスト `astro-notion-blog202502.pages.dev` だけを `https://biliotech.com` へ 301 します（パスとクエリは維持）。プレビュー用の `*.astro-notion-blog202502.pages.dev` は対象外です。このため `public/_routes.json` は `/*` を Functions に含め、`/_astro/*` などの静的アセットは除外しています。

## レート制限

`RATE_LIMIT_IP` は同一 IP から 60 秒に 3 回、`RATE_LIMIT_GLOBAL` は 60 秒に 20 回です。`namespace_id` は `81001` と `81002` です。アカウント内で他の制限と重なる場合は、両方を未使用の値に変えてからデプロイしてください。

この制限は Cloudflare の拠点ごとの概算です。全世界で合計 20 回にはなりません。IP は `CF-Connecting-IP` だけを見ます。

## ローカル確認

```sh
npm test
npx tsc --noEmit
npx wrangler deploy --dry-run
```

ローカルで `wrangler dev` を使うときのシークレットは `.dev.vars` に書きます。このファイルは git に含めません。

## CSP のハッシュ

`public/_headers` の `/contact`、`/contact/`、`/contact/*` には、本番 HTML に含まれるインラインスクリプトの sha256 を書いてあります。Google Analytics の測定 ID が `G-GNJ9JMEPD4` であることと、ヘッダーのメニュー、検索のショートカット、ページ上部へ戻るスクリプト、送信エラーを表示するスクリプトの中身に対応しています。測定 ID やこれらのスクリプトを変えたら、本番ビルドの HTML からハッシュを取り直してください。
