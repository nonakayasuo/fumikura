# Fumikura

[![CI](https://github.com/nonakayasuo/fumikura/actions/workflows/ci.yml/badge.svg)](https://github.com/nonakayasuo/fumikura/actions/workflows/ci.yml)

Fumikura（ふみくら・文庫）は、書物を納める蔵の古い呼び名です。研究テーマに合う論文を集め、候補を画面の受信箱に届け、選んだものだけを文献庫に溜めて、論文どうしのつながりを分析する道具。分野は問いません。
A small research inbox for any field: collect papers (OpenAlex, arXiv, PubMed, Crossref, Semantic Scholar), pick what to read, keep a library, and map how papers connect.

できること：

- 論文の収集（OpenAlex・arXiv、分野に合わせて PubMed・Crossref・Semantic Scholar）と、週 1 回届く受信箱
- 文献庫（読了・メモ・コレクション・タグ・PDF・カード画像）
- 参考文献と被引用をたどる、著者と掲載誌を追いかける
- つながりの図（まとまり・年ごとの流れ・中心の著者と掲載誌・トピック、コレクションごと）
- 書き出し（RIS・BibTeX・CSV・GraphML・VOSviewer）

設計は [docs/library-design.md](./docs/library-design.md)。文献の整理はこのアプリの中で完結させ、Zotero などとは RIS・BibTeX のファイルで出し入れします。

```
収集（OpenAlex・arXiv、入れていれば PubMed・Crossref・Semantic Scholar）
   ↓ 週 1 回
画面の受信箱（「未処理」）に届く
   ↓ 画面で「採用」を押す
「採用」に入る → 読了・メモ・カード画像・つながりの図
```

手元に「未処理」を溜めないのが方針です。選ばなかった候補は手元から外し、`dismissed.json` に記録して二度と取り込みません。

## はじめかた

画面だけで使う人は [使い方の手引き（docs/guide.md）](./docs/guide.md) を見てください。初めて開くと「はじめかた」の画面が出て、架空の見本のデータで全部の画面を試せます。

必要なもの: [Bun](https://bun.sh) 1.3 以上（画面の Next.js も Bun で動かす）。

1. **入れる**
   ```bash
   bun install
   cp .env.example .env
   ```
2. **設定の雛形を写す**：`bun run init` で [examples/config/](./examples/config/) が `data/config/` に写される（既にあるファイルは触らない）。雛形は分野を問わない空の形です
3. **研究テーマを書く**：画面の「設定」（右上の歯車、`/settings`）の「研究テーマ」で、研究テーマ（英語で 1〜2 文）・分類・論文の検索語を書く（鍵・データの置き場所もここで入れられる）。検索語が無いまま「候補を集める」を動かすと、集めずに止まって、書くように言う。書き方の例は [examples/themes/](./examples/themes/)（作者のテーマ：気候変動 × 偽情報）。ファイルを直接直すなら
   - `papers.yaml` の `topic`・`queries`（検索語と分類）・`categories`（分類の名前と、関係あるとみなす条件）
4. **候補の届き方**：届いた候補は「未処理」（受信箱）に入り、`adopt_window_days` 日（既定 28 日）のうちに採用・却下しなかったものは外れる
5. **試す**
   ```bash
   bun run candidates --dry-run   # 収集せず、届ける候補だけ表示（外部の API は呼ばない）
   bun run candidates --force     # 収集 → 候補を届ける（受信箱）
   bun run dev                    # 画面 http://localhost:8770
   ```
   届いた候補は、画面の「未処理」で採用・却下する
6. **毎週動かす**：画面の「仕事」（`/jobs`）で、決まった時刻に動かす予定を入れる（画面のサーバーが動いているあいだに動く。逃した回は次に起動したときに取り戻す）。macOS で画面を開いていないときも動かすなら `bun run schedule:install`（launchd）

### Mac・Windows のアプリとして開く（試験中）

入れ方は [使い方の手引き](./docs/guide.md#1-起動する)。手元で組み立てるなら（Apple シリコンの Mac）：

```bash
bun install
bun run desktop:build   # desktop/release/mac-arm64/Fumikura.app ができる
bun run desktop:open
```

「アプリケーション」に入れて使えます。データの既定は「書類」の `Fumikura`、鍵は `~/.fumikura/.env` で、リポジトリの `.env` は読みません。今までのデータを使うなら、アプリの「設定 → データの置き場所」で選んで開き直し、鍵は「設定 → 鍵」で入れ直します。

| 設定ファイル | 中身 |
| --- | --- |
| `papers.yaml` | 研究テーマ（`topic`）、分類の名前と関連度の条件（`categories`）、OpenAlex・arXiv などの検索語と分野、使う収集元（`sources`）、取得上限、和訳のモデル |
| `guardrails.yaml` | 照合の厳しさ、スコアの上限、除外する論文（blocklist）、「査読あり・上位」と表示する掲載先の名簿（自分の分野の上位誌を足す） |
| `candidates.json` | 1 回に届ける本数、受信箱に残す日数 |
| `jev-labels.yaml` | 関連度判定の検証（Jev）で使う正解ラベル（任意） |

## 書き出す

画面の右上の「書き出す」から、ファイルで落とせます。

- 論文：「採用」「読了」の論文を RIS（Zotero・EndNote・Mendeley）か BibTeX（LaTeX）で。却下以外のすべても選べる

## データの置き場所

既定はリポジトリ直下の `data/`（git 管理外）。別の場所（自分のノートのリポジトリなど）に置くなら `.env` に書きます。

```
FUMIKURA_DATA=~/my-notes/research
FUMIKURA_ENV_FILE=~/my-notes/.env   # 鍵を別の .env にまとめているとき（任意）
```

```
$FUMIKURA_DATA/
  papers/      papers.json（本体）・papers.manual.json（手で足す論文）・library.json（コレクション・タグ・結び付けた PDF の場所）・dismissed.json・bibliography.md・network.json（つながりの図）など
  candidates/  inbox.json（受信箱に入れた候補）・state.json（最後に届けた日）
  config/      上の設定ファイル
```

## 鍵（`.env`）

| 変数 | 用途 | 無いとき |
| --- | --- | --- |
| `OPENALEX_API_KEY` | OpenAlex の専用枠 | 共有の無料枠で動く（使い切ると止まる） |
| `CLOUDFLARE_ACCOUNT_ID`・`CLOUDFLARE_API_TOKEN` | 要旨の和訳（既定のモデル `@cf/openai/gpt-oss-120b` は Cloudflare Workers AI で動く。トークンは「Workers AI」の権限で作る） | 和訳しない |
| `OPENROUTER_API_KEY` | Jev（関連度判定の検証）。和訳のモデルを OpenRouter のもの（`anthropic/…` など）にしたとき | Jev を使わない |

## コマンド

| コマンド | 中身 |
| --- | --- |
| `bun run init` | 設定の雛形を `config/` に写す |
| `bun run demo:make` | 見本のデータ（`examples/demo/`、すべて架空）を作り直す。データの形を変えたら走らせる（テストが古い見本を見つける） |
| `bun run dev` / `bun run open` | 画面を起動する（`open` は起動してブラウザで開く） |
| `bun run papers:collect` | 論文を集め、検証し、`bibliography.md` を書き出す |
| `bun run papers:import <ファイル・DOI・arXiv ID>…` | 文献庫に入れる（RIS・BibTeX のファイル、DOI・arXiv ID。`-c <分類>`・`--collection <名前>`。RIS の KW・BibTeX の keywords はタグになる）。入れた論文は「採用」に入り、手で足した論文（`papers.manual.json`）として次の収集でも残る。画面の論文の「取り込む」でも同じ |
| `bun run papers:enrich` | 被引用数・掲載誌などを取り直す |
| `bun run papers:translate` | 要旨を和訳する（訳済みは飛ばす） |
| `bun run papers:validate` | 照合の検査とレポート |
| `bun run papers:network` | 「採用」「読了」の論文の引用・共著・所属を OpenAlex から引き、「つながり」の図（`/network`）のデータを作る（`candidates` の最後にも自動で走る。`--refresh` で取り置きを捨てて引き直す） |
| `bun run candidates` | 収集 → 候補を受信箱に入れる → 手元の未処理を外す（週 1 回。`--dry-run`・`--force`・`--no-collect`・`--clear`）。画面の「仕事」の「候補を集めて届ける」と同じ |
| `bun run schedule:install` | `candidates` を毎週日曜 7:30 に動かす（macOS の launchd。曜日は `-- --weekday 1` のように 0=日〜6=土 で変える。`schedule:uninstall` で外す）。画面の「仕事」に結果とログが出る。画面の中の予定と両方入れても、同じ仕事は同時に一つだけ動く |
| `bun run test` / `bun run typecheck` | テストと型チェック（CI は Linux と Windows） |

## 構成

| パス | 中身 |
| --- | --- |
| `packages/papers` | 論文の収集（OpenAlex・arXiv・PubMed・Crossref・Semantic Scholar）、関連度の判定、照合、優先度、和訳、書き出し |
| `packages/candidates` | 候補を受信箱に届ける |
| `packages/jev` | 判断専用のモデル Jev の呼び出しと、人のラベルとの一致の指標 |
| `packages/shared` | データと設定の置き場所、`.env` の読み込み |
| `app` | 画面（Next.js）。論文の一覧・詳細、状態の切り替え、メモ、カード画像、論文どうしのつながりの図（d3） |

収集の方針と設定の詳細は [docs/papers.md](./docs/papers.md)（関連度判定・査読論文の比率・Jev との比較・和訳）。画面だけで使えるようにする計画（Zotero のようなアプリ）は [docs/gui-design.md](./docs/gui-design.md)。どの分野でも使える文献庫（Zotero ＋ カスタマイズ）に広げる計画は [docs/library-design.md](./docs/library-design.md)。

## 外部サービスと注意

- **画面は自分の PC だけで使う前提**です。認証が無いので、`127.0.0.1`（自分の PC）でだけ待ち受ける
- **OpenAlex**：論文のメタデータは [CC0](https://openalex.org/about)。鍵（`OPENALEX_API_KEY`）が無いと共有の無料枠になる
- **arXiv**：Thank you to arXiv for use of its open access interoperability.（[arXiv API の案内](https://info.arxiv.org/help/api/index.html)）
- **Cloudflare Workers AI**：要旨の和訳で、題名と要旨を送る（既定のモデルのとき）。鍵が無ければ使わない
- **OpenRouter**：和訳のモデルを OpenRouter のものにしたときは、題名と要旨を送る。鍵が無ければ使わない
- このリポジトリの MIT ライセンスはコードだけに及ぶ。集めた論文のデータは、それぞれの提供元の条件に従う

## ライセンス

[MIT](./LICENSE)
