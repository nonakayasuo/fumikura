# Fumikura

[![CI](https://github.com/nonakayasuo/fumikura/actions/workflows/ci.yml/badge.svg)](https://github.com/nonakayasuo/fumikura/actions/workflows/ci.yml)

Fumikura（ふみくら・文庫）は、研究テーマに合う論文を集め、読みたいものを選んで文献庫にため、論文どうしのつながりを見渡すためのアプリです。分野は問いません。名前は、書物を納める蔵の古い呼び名から付けました。
A small research inbox for any field: collect papers (OpenAlex, arXiv, PubMed, Crossref, Semantic Scholar), pick what to read, keep a library, and map how papers connect.

![論文の画面](docs/images/guide/papers.png)

できること：

- **集める**：OpenAlex と arXiv（分野に合わせて PubMed・Crossref・Semantic Scholar）から論文を集め、候補を毎週届ける
- **選ぶ・ためる**：採用・却下を選び、メモ・コレクション・タグ・PDF を添えて整理する
- **広げる**：引用をたどって関連する論文を探し、著者や掲載誌をフォローする
- **見渡す**：論文どうしのつながりを図にし、グループ・年ごとの流れ・中心の著者を見る
- **書き出す**：RIS・BibTeX・CSV・GraphML・VOSviewer

設計は [docs/library-design.md](./docs/library-design.md)。文献の整理はこのアプリの中で完結し、Zotero などとは RIS・BibTeX のファイルでやり取りできます。

```
収集（OpenAlex・arXiv、設定していれば PubMed・Crossref・Semantic Scholar）
   ↓ 週 1 回
画面の受信箱（「未処理」）に届く
   ↓ 画面で「採用」を押す
「採用」に入る → 読了・メモ・カード画像・つながりの図
```

「未処理」をため込まないように、期限までに選ばなかった候補は自動で外れます。外れた候補は `dismissed.json` に記録し、二度と取り込みません。届ける本数の上限からあふれた候補は記録せず、次の収集でまた候補になります。

## はじめかた

画面だけで使うときは、[使い方ガイド](./docs/guide.md) を見てください。初めて開くと「はじめかた」の画面が出て、架空のサンプルですべての画面を試せます。ここでは、ターミナルから使う手順を説明します。

必要なもの：[Bun](https://bun.sh) 1.3 以上（画面の Next.js も Bun で動きます）

1. **インストールする**
   ```bash
   bun install
   cp .env.example .env
   ```
2. **設定のひな形をコピーする**：`bun run init` で、[examples/config/](./examples/config/) を `data/config/` にコピーします（すでにあるファイルは上書きしません）
3. **研究テーマを登録する**：画面の「設定 → 研究テーマ」（`/settings`）で、研究テーマ（英語で 1〜2 文）・分類・論文の検索語を入力します。検索語がないと、収集は始まりません。書き方の例は [examples/themes/](./examples/themes/)（作者のテーマ：気候変動 × 偽情報）にあります。ファイルを直接編集するときは、次の項目を書き換えます
   - `papers.yaml` の `topic`・`queries`（検索語と分類）・`categories`（分類の名前と、候補にする条件）
4. **候補を確かめる**：届いた候補は「未処理」（受信箱）に入ります。`adopt_window_days` 日（初期設定は 28 日）以内に採用・却下しなかったものは外れます
5. **試す**
   ```bash
   bun run candidates --dry-run   # 収集せず、届ける候補だけを表示（外部の API は呼ばない）
   bun run candidates --force     # 収集 → 候補を届ける（受信箱）
   bun run dev                    # 画面 http://localhost:8770
   ```
6. **定期実行を設定する**：画面の「収集」（`/jobs`）で、曜日と時刻を決めます。定期実行は画面のサーバーの起動中に動き、逃した回は次の起動時に実行します。macOS で画面を開いていないときも動かすなら、`bun run schedule:install`（launchd）を使います

### Mac・Windows のアプリとして開く（試験中）

ダウンロードと開き方は [使い方ガイド](./docs/guide.md#1-起動する) にあります。自分でビルドするときは、次を実行します（Apple シリコンの Mac の場合）。

```bash
bun install
bun run desktop:build   # desktop/release/mac-arm64/Fumikura.app ができる
bun run desktop:open
```

できたアプリは「アプリケーション」フォルダに移して使えます。データは「書類」の `Fumikura`、API キーは `~/.fumikura/.env` に保存し、リポジトリの `.env` は読みません。これまでのデータを使うときは、アプリの「設定 → データの保存先」で選んで開き直し、API キーは「設定 → API キー」で入力し直してください。

| 設定ファイル | 中身 |
| --- | --- |
| `papers.yaml` | 研究テーマ（`topic`）、分類の名前と関連度の条件（`categories`）、OpenAlex・arXiv などの検索語と分野、使う収集元（`sources`）、取得上限、和訳のモデル |
| `guardrails.yaml` | 照合の厳しさ、スコアの上限、除外する論文（blocklist）、「査読あり・上位」と表示する掲載先のリスト（自分の分野の主要誌を追加できる） |
| `candidates.json` | 1 回に届ける本数、受信箱に残す日数 |
| `jev-labels.yaml` | 関連度判定の検証（Jev）で使う正解ラベル（任意） |

## 書き出す

論文の画面の「書き出し」から、「採用」と「読了」の論文を RIS（Zotero・EndNote・Mendeley 向け）か BibTeX（LaTeX 向け）でダウンロードできます。却下した論文を除くすべても選べます。

## データの保存先

初期設定では、リポジトリ直下の `data/`（git の管理外）に保存します。別の場所に保存するときは、`.env` に書きます。

```
FUMIKURA_DATA=~/my-notes/research
FUMIKURA_ENV_FILE=~/my-notes/.env   # API キーを別の .env にまとめているとき（任意）
```

```
$FUMIKURA_DATA/
  papers/      papers.json（本体）・papers.manual.json（手動で追加した論文）・library.json（コレクション・タグ・関連付けた PDF の場所）・dismissed.json・bibliography.md・network.json（つながりの図）など
  candidates/  inbox.json（受信箱の候補）・state.json（最後に届けた日）
  config/      上の設定ファイル
```

## API キー（`.env`）

| 変数 | 用途 | ないとき |
| --- | --- | --- |
| `OPENALEX_API_KEY` | OpenAlex の専用枠 | 共有の無料枠を使う（使い切ると収集が止まる） |
| `CLOUDFLARE_ACCOUNT_ID`・`CLOUDFLARE_API_TOKEN` | 要旨の翻訳と、本文を読むこと（初期設定のモデル `@cf/openai/gpt-oss-120b` は Cloudflare Workers AI で動く。トークンは「Workers AI」の権限で作る） | 翻訳しない |
| `OPENROUTER_API_KEY` | Jev（関連度判定の検証）。翻訳のモデルを OpenRouter のもの（`anthropic/…` など）にしたとき | Jev を使わない |

## コマンド

| コマンド | 中身 |
| --- | --- |
| `bun run init` | 設定のひな形を `config/` にコピーする |
| `bun run demo:make` | サンプルデータ（`examples/demo/`、すべて架空）を作り直す。データの形式を変えたら実行する（古いままだとテストが失敗する） |
| `bun run dev` / `bun run open` | 画面を起動する（`open` は起動してブラウザで開く） |
| `bun run papers:collect` | 論文を集め、検証し、`bibliography.md` を書き出す |
| `bun run papers:import <ファイル・DOI・arXiv ID>…` | 文献庫に追加する（RIS・BibTeX のファイル、DOI・arXiv ID。`-c <分類>`・`--collection <名前>`。RIS の KW・BibTeX の keywords はタグになる）。追加した論文は「採用」に入り、`papers.manual.json` に記録するので、次の収集のあとも残る。画面の「取り込み」と同じ |
| `bun run papers:enrich` | 被引用数・掲載誌などを取得し直す |
| `bun run papers:translate` | 要旨を和訳する（翻訳済みのものは除く） |
| `bun run papers:validate` | 取得した情報の照合結果を検査し、レポートを作る |
| `bun run papers:network` | 「採用」「読了」の論文の引用・共著・所属を OpenAlex から取得し、「つながり」の図（`/network`）のデータを作る（`candidates` の最後と、採用・却下のあとに「つながり」を開いたときにも自動で実行する。`--refresh` でキャッシュを使わずに取得し直す） |
| `bun run candidates` | 収集 → 候補を受信箱に届ける → 期限の過ぎた未処理を外す（週 1 回。`--dry-run`・`--force`・`--no-collect`・`--clear`）。画面の「収集」の「候補を集める」と同じ |
| `bun run schedule:install` | `candidates` を毎週日曜 7:30 に実行する（macOS の launchd。曜日は `-- --weekday 1` のように 0=日〜6=土 で変える。`schedule:uninstall` で解除）。結果とログは画面の「収集」に表示する。画面の定期実行と両方を有効にしても、同時に実行するのは一つだけ |
| `bun run test` / `bun run typecheck` | テストと型チェック（CI は Linux と Windows） |

## 構成

| パス | 中身 |
| --- | --- |
| `packages/papers` | 論文の収集（OpenAlex・arXiv・PubMed・Crossref・Semantic Scholar）、関連度の判定、照合、優先度、和訳、書き出し |
| `packages/candidates` | 候補を受信箱に届ける |
| `packages/jev` | 判断専用のモデル Jev の呼び出しと、人のラベルとの一致の指標 |
| `packages/shared` | データと設定の置き場所、`.env` の読み込み |
| `app` | 画面（Next.js）。論文の一覧・詳細、状態の切り替え、メモ、カード画像、論文どうしのつながりの図（d3） |

くわしい説明は次の文書にあります。

- [docs/papers.md](./docs/papers.md)：収集の方針と設定（関連度の判定・査読論文の比率・Jev との比較・和訳）
- [docs/gui-design.md](./docs/gui-design.md)：画面とアプリの設計
- [docs/library-design.md](./docs/library-design.md)：文献庫の設計

## 外部サービスと注意

- **画面は自分のパソコンだけで使う前提**です。認証がないため、`127.0.0.1` だけで待ち受けます。スマホなど自分のほかの端末からは、[Tailscale を通して開けます](./docs/guide.md#9-スマホやほかのパソコンから開く)
- **OpenAlex**：論文のメタデータは [CC0](https://openalex.org/about)。API キー（`OPENALEX_API_KEY`）がないときは共有の無料枠を使います
- **arXiv**：Thank you to arXiv for use of its open access interoperability.（[arXiv API の案内](https://info.arxiv.org/help/api/index.html)）
- **Cloudflare Workers AI**：初期設定のモデルで要旨を翻訳するとき、タイトルと要旨を送信します。API キーがなければ使いません
- **研究テーマの下書き**：「AI で下書き」を押すと、入力した文を翻訳と同じサービスに送信します
- **AI に聞く**：検索の窓で AI に質問すると、質問と、集めた論文のタイトル・著者・掲載誌・状態・被引用数・要旨を、翻訳と同じサービスに送信します。メモ・タグ・コレクションは送信しません
- **論文の本文**：「要点を読む」と質問では、PDF から取り出した本文と質問を、翻訳と同じサービス（Cloudflare Workers AI か OpenRouter）に送信します。初めて送る前に確認します
- **OpenRouter**：翻訳に OpenRouter のモデルを使うとき、タイトルと要旨を送信します。API キーがなければ使いません
- このリポジトリの MIT ライセンスは、コードだけに適用されます。集めた論文のデータは、それぞれの提供元の条件に従ってください

## ライセンス

[MIT](./LICENSE)
