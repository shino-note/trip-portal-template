# 旅行ポータル テンプレート — AIエージェントに作らせて使う旅行ポータル

旅行の「情報」「しおり（日程）」「地図」「持ち物」「精算（割り勘・送金記録）」の5つを、1つの小さなWebポータルにまとめるテンプレートです。国内旅行・海外旅行どちらでも使えます。

プログラマーでなくても、**PC を操作できる自分の AI エージェントに、このリポジトリ（https://github.com/shino-note/trip-portal-template）の `AGENT_SETUP.md` の手順を実行させる**だけで、自分の旅行用ポータルをインターネット上に公開（デプロイ）できる設計になっています。公開先は、Webサイトを無料で公開できるクラウドサービス「Cloudflare」で、**クレジットカード登録不要・無料**です。

もともとは個人的な旅行のために運用していた非公開の旅行ポータルをヒントに、ゼロから作り直した汎用テンプレートです。サンプルデータはすべて架空のものです。

開発の経緯と設計の意図は Qiita 記事で紹介しています：[AIエージェントにデプロイさせる旅行ポータル「trip-portal-template」を公開しました](https://qiita.com/shino-note/items/59cad1782cfe102aabbf)

## スクリーンショット

<img src="docs/screenshots/01-info.png" width="170" alt="情報タブ"> <img src="docs/screenshots/02-itinerary.png" width="170" alt="しおりタブ"> <img src="docs/screenshots/03-map.png" width="170" alt="地図タブ"> <img src="docs/screenshots/04-packing.png" width="170" alt="持ち物タブ"> <img src="docs/screenshots/05-settle.png" width="170" alt="精算タブ">

## 始める前に必要なもの

- **PC**（Windows / Mac。※クラウド上で動くエージェントを使う場合は、スマホだけでも可）
- **PC を操作できる AI エージェント**（ファイルの編集やコマンドの実行ができるタイプ。例: Claude Code、Cursor、Antigravity、Codex、Muse など）
  - ※ ブラウザの通常チャット（ChatGPT や Gemini のチャット画面など、PC を操作できないもの）だけでは、公開まで自動で進めることはできません
  - ※ Muse のようなクラウド上で動くエージェントなら、自分の PC がなくてもスマホからの指示だけで進められます（このテンプレート自体も Muse で作りました）。Muse には無料プランもあり、ある程度の枠は無料で使えます
- **Node.js 22.18 以上**（24 推奨。エージェントの作業環境に必要です。未導入でも大丈夫です。その場合、導入作業だけは案内に従って自分で行います。下の「3つだけ」の注記も参照してください）
- **無料の Cloudflare アカウント**（まだ無くても大丈夫です。途中でエージェントが作り方を案内します。支払い方法の登録は不要です）
- **ざっくりした旅行メモ**（行き先・日程・メンバー・泊まりたい場所など。決まっていない項目はエージェントが提案します）

## 作り方: AIエージェントに渡すスタータープロンプト

AI エージェントを開いて、次の文章をそのままコピペして送ってください（リポジトリの取得からエージェントが行います）。

```text
このリポジトリを私の旅行用ポータルとしてセットアップしてください。
リポジトリ: https://github.com/shino-note/trip-portal-template
手元にない場合は、まず git clone https://github.com/shino-note/trip-portal-template.git で取得してください（ZIPをダウンロードして解凍しても構いません）。
まず AGENT_SETUP.md を最初から最後まで読み、その手順に厳密に従ってください。
Step 0 のローカルデモで動作確認をしてから、Step 1 以降の Cloudflare 本番デプロイに進んでください。
⛔ と書かれたステップ（Node.js の導入、Cloudflare のサインアップ／ログイン、必要に応じて API トークンの作成）だけは私が自分で行います。そこに来たら、何をすればよいか一文で教えて止まってください。
旅行の内容は config/trip.json を私の旅行に合わせて書き換え、npm run validate で検証してからデプロイしてください。
デザイン（テーマカラーやヘッダー画像）は、私に相談しながら決めてください。私が「おまかせ」と言ったら、行き先に合うものを提案して決めてください。
秘密情報（APIキー等）をファイルに書き込んだり、コミットしたりしないでください。
完成したら、発行された https://〜.workers.dev の専用URLを私に渡してください。
完了報告の最後に、このページをさらに改良する相談に乗る旨を一言添えてください。
```

### あなたが自分でやることは3つだけです

1. エージェントからの質問（旅行の内容・デザイン）に答える
2. Cloudflare の無料アカウント作成／ログイン（ブラウザ操作。ここだけエージェントには代行できません）
3. 完成した URL を確認して、同行者に共有する

※ Node.js が未導入の場合は、その導入作業だけ追加でお願いします（エージェントが手順を案内します）。スタータープロンプトで「⛔ のステップは自分で行う」としているのは、この導入と Cloudflare のログイン等です。

所要時間の目安は10〜20分程度です。**独自ドメインは不要**で、無料の専用 URL（`https://〜.workers.dev`）が発行されます。同行者にその URL を送れば、スマホでそのまま使えます（ホーム画面に追加すればアプリのように開けます）。

## 機能

- **情報タブ**: 出発までのカウントダウン、日程の概要、為替（設定レート＋実勢レートの参考表示。レートはこのタブから直接変更でき、精算の換算にも即反映される）、宿泊、スポット、メンバー。基本は `config/trip.json` から生成
- **しおりタブ**: 日別の詳しい行程（時刻入りタイムライン）とスポット投票（「行きたい」票数を全員で共有）
- **地図タブ**: スポットと宿泊先のピン地図（Leaflet + OpenStreetMap、APIキー不要）と現在地表示、各スポットから Google マップを開くリンク。座標は `config/trip.json` の `spots[].lat/lng` と `lodging.lat/lng` に入れます（地図ライブラリが読み込めない環境ではリンク一覧だけでも使えます）
- **持ち物タブ**: カテゴリ別の持ち物チェックリスト（チェック状態はサーバーに保存され全員で共有、進捗バー付き）と、旅のミッション（達成チェック）
- **精算タブ**: 支出の追加・一覧（支払者・金額・日付・割り勘メンバー）、残高と最小送金回数の精算計算、送金ごとの「支払い済み／未払い」記録（タイムスタンプ付き）。支払者と割り勘対象は名前のボタン（チップ）で選べます
- **チャット**: 既定では定型文を返すお試しモードです。チャット内の設定から自分の AI サービスのキー（OpenAI 互換の API キー）を接続すると、本物の AI が旅行データを踏まえて答えます（BYOK）。キーは使っている端末のブラウザ内にだけ保存され、ポータルのサーバーには送られません
- **PWA**: スマートフォンのホーム画面に追加してアプリのように使えます（精算などのデータは、開くたびに毎回最新の状態を取得します）
- **デザイン**: テーマカラー・ヘッダー画像・支出フォームの入力例は `config/trip.json` の `design` で変更できます。セットアップのとき、AIエージェントが行き先に合わせて提案・聞き取りする想定です（サンプルのソウル向けの見た目をそのまま使わないための仕組み）

※ 写真の共有機能は含んでいません（日程・精算・持ち物に絞ったテンプレートです）

## 料金について（無料です）

このテンプレートが使うのは Cloudflare Workers と D1 だけで、**どちらも無料プランの範囲で動作します。支払い方法（クレジットカード等）の登録は一切不要です**。

- Workers（本体）と D1（データベース）は、無料プランでは「枠を超えたら課金」ではなく「枠を超えたらその期間止まる」仕組みです（Workers: 10万リクエスト/日、D1: 容量 5GB などが目安）。
- 数人〜数十人の旅行ポータルで無料枠を超えることはまずありません。

## ⚠️ セキュリティ上の注意（認証について）

**このテンプレートにはログイン認証がありません。** 本番デプロイした URL を知っている第三者は誰でも、日程・宿泊先・メンバー名を閲覧でき、支出の追加・削除や支払い済みの切り替えまでできてしまいます。実運用では次のいずれかを必ず行ってください。

- Cloudflare Access 等でアクセス制限をかける（推奨）
- URL を関係者以外に共有しない・公開場所に貼らない
- 実住所・電話番号などの機密情報をポータルに書かない

## 精算の丸めルール

- 支出は等分し、割り切れない端数は先頭のメンバーから1単位ずつ配って合計を一致させます
- 送金金額は `config/trip.json` の `currency.settlement_rounding`（デモのKRW設定では10）単位に四捨五入します。丸め後に0になる送金は省略し、その単位未満の残差は切り捨て（精算済み）扱いです。丸め単位は通貨に合わせて設定でき、USD・EUR のような小数通貨（`decimals: 2`）にも対応します。なお `settlement_rounding` は最小通貨単位の整数で指定します（USD で10セント単位に丸めるなら `10`、1ドル単位なら `100`）

## 開発者・手元で試したい方向け

### まずデモを触る（アカウント不要・無料）

手元のPCでローカルに動かす手順です。インターネットには公開されません。**PCが必要です（スマートフォンだけでは実行できません）。** アカウント登録や秘密情報の入力も不要で、止めてフォルダを消せば終わりです。

#### 前提

- Node.js 22.18 以上（24 推奨）。`node --version` で確認できます。未導入の場合は [nodejs.org](https://nodejs.org/) から LTS（安定版）をインストールしてください。

#### 手順

Mac の「ターミナル」または Windows の「PowerShell」を開いて実行します。

```bash
git clone https://github.com/shino-note/trip-portal-template.git
cd trip-portal-template
npm install
npm run demo
```

起動したら http://localhost:8787 をブラウザで開いてください。ZIP で取得した場合は、解凍したフォルダへ `cd` してから同じコマンドを実行します。

架空の「ソウル2泊3日の旅」サンプルデータ（メンバー5人・支出10件、精算の一部は支払い済み）が入った状態で表示されます。各タブを切り替えて自由に触ってください。

#### 止め方・再起動

- 止める: ターミナルで `Ctrl + C`
- 再起動: `npm run demo` を再実行。**データはサンプル初期状態に戻ります**（デモ中の入力は保存されません）

### 構成

```
config/   trip.json（旅行データ）+ trip.schema.json（JSON Schema）
src/      worker.ts（共通のfetchハンドラ）/ settle.ts（精算計算）
          local-store.ts（デモ用: node:sqlite）
          cloudflare-store.ts（本番用: D1）/ local-server.ts（デモサーバー）
          seed.ts（架空サンプルデータ）
static/   フロントエンド（素のHTML/CSS/JS、ビルド不要）
scripts/  validate-config.mjs / setup.mjs
seed/     schema.sql（D1用）
docs/     CREDITS.md / screenshots/
```

依存パッケージはゼロです（Node 22.18+ の組み込み機能だけで動作）。TypeScript は Node の型ストリッピングで直接実行します。

### 自分の旅行に合わせる

1. `config/trip.json` を編集（タイトル・日程・メンバー・通貨・為替レート・機能ON/OFF）
2. `npm run validate` で検証
3. ローカル確認は `npm run demo`、本番は `AGENT_SETUP.md` の手順でデプロイ

## ライセンス

MIT License（`LICENSE` 参照）。使用している外部サービス・ライブラリの帰属表示は [docs/CREDITS.md](docs/CREDITS.md) にまとめています。

---

## English summary

A small trip-portal template with five tabs — trip info (countdown, schedule,
live FX reference), a day-by-day itinerary ("shiori") with spot voting, a
Leaflet/OpenStreetMap map, a shared packing checklist with missions, and
expense splitting with settlement tracking — designed to be deployed *by your
own AI agent*: hand the repo to your agent and tell it to follow
`AGENT_SETUP.md`.
Production runs entirely on Cloudflare (Workers + D1, free plan, no payment
method required). The local demo needs
nothing but Node.js 22.18+ (24 recommended): `npm install && npm run demo` starts the full portal on
http://localhost:8787 seeded with a fully fictional Seoul sample trip (5 members,
10 expenses in KRW, mixed paid/unpaid settlement).
Zero npm dependencies, no secrets anywhere. The built-in chat endpoint is a
clearly labelled demo stub; real AI chat is BYOK — a visitor can enter their
own OpenAI-compatible API key in the chat settings, and the browser then
talks to the provider directly with the trip data as context. Keys stay in
that device's localStorage and are never sent to the portal server.
Settlement transfers are rounded to the unit set in config
(`currency.settlement_rounding`, 10 KRW in the demo); sub-unit residuals are forgiven.
Decimal currencies such as USD/EUR (`decimals: 2`) are supported.
