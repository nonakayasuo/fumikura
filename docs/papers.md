# 論文の収集（packages/papers）

収集・照合・優先度・和訳の方針と設定の詳細。コマンドの一覧は [README](../README.md)。

## Jev との比較（試験）

収集時の関連度判定（[`src/filter/relevance.ts`](../packages/papers/src/filter/relevance.ts) のキーワード判定）を、
TypeSafe の判断専用モデル Jev に置き換えると良くなるかを確かめるスクリプト。Jev は OpenRouter の
Decisions API（`POST /api/alpha/decisions`）で呼ぶ。料金は入力 100 万トークンあたり $0.042 で、全件回しても 1 セント未満。

```bash
# リポジトリ直下の .env に OPENROUTER_API_KEY=... を書いてから（https://openrouter.ai/keys）
bun run papers:jev-compare -- --dry-run            # 件数と送信内容の確認（API は呼ばない）
bun run papers:jev-compare                         # 正解のある論文だけで比べる
bun run papers:jev-compare -- --include-unlabeled  # 未処理の論文も Jev で並べてレポートに載せる
```

- 正解は自分の判断を使う: 自動収集した論文のうち、採用・読了（`queued` / `reviewed`）＝関連あり、却下（`rejected`）＝関連なし。
  未処理の論文や手動登録の文献は [`jev-labels.yaml`](../examples/config/jev-labels.yaml) に書いたものだけ採点に入る（そちらが優先）
- Jev への問いは 2 つ: `relevant`（はい／いいえ、P ≥ 0.5 で関連あり）と `relevance`（4 段階、Related 以上で関連あり）。
  渡すのはタイトルと要旨だけで、カテゴリは渡さない（キーワード判定の答えを漏らすため）
- 質問は、画面の「設定 → 研究テーマ → Jev への質問」か `papers.yaml` の `jev` で変えられる。空なら `topic` から作る
- 結果は `$FUMIKURA_DATA/papers/jev-compare-report.md`（指標・食い違い・取り違え・未処理の並び）。
  Jev の返りは `$FUMIKURA_DATA/papers/jev-compare.json` に取っておき、同じモデル・同じ問いなら再実行しても呼び直さない（`--fresh` で全件やり直す）
- モデルは版を固定した `typesafe/jev-1.13` が既定（`--model typesafe/jev-latest` で変えられる）
- コードは [`src/jev/`](../packages/papers/src/jev/)

## 設定

`config/papers.yaml`で検索クエリ・カテゴリ・取得上限を変更。

`config/guardrails.yaml`で enrich 照合・スコア上限・blocklist を変更（SSOT）。

- `contact_email`: OpenAlex polite pool 用（任意のメールアドレス）
- `queries`: テーマごとの OpenAlex / arXiv 検索語。`pubmed`・`crossref`・`semanticscholar` を書くと、その収集元だけ別の語で探す（書かなければ `openalex` の語で探す）
- `limits.per_query`: 1クエリあたり最大件数（収集元ごとの指定が無いときの既定）
- `limits.min_relevance_score`: 関連性スコア下限

### OpenAlex の API キー

鍵を渡さないと、そのネットワークの IP を共有する全員で 1 日の無料枠を分け合うことになる。2026-09-27 に実際に枠を使い切り、収集も enrich も 429 で止まった。**鍵は無料で、専用の枠が付く。**

1. https://help.openalex.org/api/authentication/ で鍵を取る
2. リポジトリ直下の `.env` に足す

```
OPENALEX_API_KEY=your-key-here
```

鍵はヘッダ（`Authorization: Bearer`）で送る。クエリ文字列に載せるとログや再試行の警告に残るため。`collect` の冒頭に、鍵を使っているかどうかを 1 行出す。

鍵が無くても動くが、枠を使い切れば止まる。

### 要旨の日本語訳（`translate`）

`bun run papers:translate` で要旨の和訳を作り、`papers.json` の `abstractJa` に入れる。訳済みは訳し直さないので、収集のたびに走らせても新しく入ったぶんだけ課金される。モデルは `papers.yaml` の `translate.model`。`@cf/…`（既定 `@cf/openai/gpt-oss-120b`）は Cloudflare Workers AI（`CLOUDFLARE_ACCOUNT_ID`・`CLOUDFLARE_API_TOKEN`）、それ以外（`anthropic/claude-haiku-4.5` など）は OpenRouter に送る。

画面の「翻訳」は、論文 1 本の要旨を選んだ言語に翻訳する（`translate/one.ts`、言語の一覧は `translate/languages.ts`）。モデルは同じ。日本語は `abstractJa` に、ほかの言語は `papers/translations.json` に入れる。

以下の残高の話は OpenRouter のモデルを使うときだけ。

OpenRouter の残高が少ないときは `in_flight_budget_exhausted`（同時実行中のぶんを引くと足りない）が出る。これは待てば通るので再試行の対象にしてあるが、それでも通らないときは `--concurrency 1` を付けると同時実行を 1 本に絞れる。残高そのものが足りない場合は打ち切り、訳せたぶんまでを保存して中断する。

### 本文を読む（`read/`）

画面の「要点を読む」と質問。`read/text.ts` が PDF を手に入れて文字にし、`read/reader.ts` が AI に聞き、`read/check.ts` が答えを本文と突き合わせる。結果は `papers/readings.json` に入れる。本文は保存先に置かず、取り出した文字だけをキャッシュに取り置く。

モデルは `papers.yaml` の `read.model`（書き方は `translate.model` と同じ）。省略すると `@cf/deepseek-ai/deepseek-v4.1-flash-1214`、翻訳に OpenRouter のモデルを選んでいれば、それと同じモデルを使う。

2026-12-30 に、作者の文献庫の論文で試して決めたこと（モデルの比較より上の項目は `@cf/openai/gpt-oss-120b` で試した）。

- **項目は 1 つずつ別に聞く。** 5 項目をまとめて聞くと、別の欄の内容が混ざり、書いてあることを「ない」と答えた
- **引用は本文と照合し、一致したものだけを出す。** 試作では 2 本の論文で 29 件中 20 件しか一致しなかった（残りは言い換えや継ぎはぎ）
- **答えにある数が本文のどこにも無ければ、印を付ける。** 84B（840 億）を「84 億」と訳した例があった。引用だけと比べると、正しい数にも 1 つの答えで 10 個ほど印が付き、役に立たなかった
- **別の公開版も探す。** 13 本のうち、登録済みの PDF を取れたのは 4 本、OpenAlex が知っているほかの版も使うと 9 本。断られた（403）ものは回り込まない
- **別の版を読んだら知らせる。** 同じ論文でも、影響を受けた論文の数が掲載版で 294 本、arXiv 版で 329 本だった

モデルの比較（論文 2 本 × 5 項目を 1 回ずつ。差は目安で、答えの内容の正しさは全部は確かめていない）。

| モデル | 引用の一致 | いちばん遅い答え | 備考 |
| --- | --- | --- | --- |
| **DeepSeek V4.1 Flash（初期設定）** | 29/30 | 5 秒 | |
| gpt-oss-120b | 24/30 | 26 秒 | civil war を「民間戦争」と訳すことがある。文体が混ざる |
| Gemma 4 26B | 21/27 | 19 秒 | 引用を 1 つも確かめられない答えが 2 つ |
| Qwen 3.8 27B | 10/12 | 50 秒で時間切れ | 10 問中 6 問が時間切れ |

gpt-oss 以外は、考える機能を切った条件。切らないと時間切れが多かった。

残っている弱点：用語の訳や解釈の間違いは、照合では見つけられない。

### AI に聞く（`ask/`）

検索の窓（⌘K）の「AI に聞く」。`ask/ask.ts` が、使い方ガイド（`docs/guide.md`）と集めた論文の一覧を渡し、1 回で答えさせる。モデルは「本文を読む」と同じ（`read.model`）。

- **一覧は丸ごと渡す。** 検索語を作らせて絞り込む方式は、言葉の違い（日本語の質問と英語の要旨）で取りこぼすため。30 万字を超えそうなら要旨を短くし、それでも入らない分は渡さず、画面に本数を出す
- **論文は番号で答えさせ、実在する番号だけを出す。** 画面とガイドの章も、決まったものだけを受け付ける
- **書けた分から出す。** 全部書き終わるのを待つと 3〜4 秒かかるが、最初の文は 1 秒以内に届く。論文も、書き終わったものから並べる（`parsePartial`）
- **メモ・タグ・コレクションは渡さない。** 送る内容は、窓の下にいつも出す
- AI は答えるだけで、採用・却下や設定の変更はしない

### OpenAlex での探し方

題名と要旨に検索語がある論文を、関連度の順に取る（`title_and_abstract.search`）。`"fake news" AND (climate OR warming)` のような書き方も使える。
新しく候補になる論文が 1 ページに 1 本も無ければ、次のページへ進む（`sources.openalex.max_pages`、省略時 3）。

2026-12-26 までは、本文まで探して被引用数の順に取っていた。本文のどこかに語が出るだけの有名な論文が上を占めたので、3 つの取り方を比べて決めた。
題名か要旨に検索語がすべてある論文の数を、優先度の順の上位 10 本と、取った 40 本で数えたもの（検索語 1 つあたりの平均。語の有無だけを見ていて、読む価値は測っていない）。

| 取り方 | 8 分野の検索語：上位 10 本 | 同：40 本 | 作者のテーマの 13 語：上位 10 本 | 同：40 本 |
| --- | --- | --- | --- | --- |
| 本文まで探し、被引用数の順（以前） | 0.6 | 1.0 | 0.0 | 0.1 |
| 本文まで探し、関連度の順 | 8.8 | 36.6 | 5.5 | 25.0 |
| 題名と要旨を探し、被引用数の順 | 8.0 | 31.3 | 7.5 | 29.8 |
| **題名と要旨を探し、関連度の順（今）** | **10.0** | **39.1** | **8.5** | **33.0** |

検索語が題名にも要旨にも無い論文（要旨が OpenAlex に無いものを含む）は届かなくなる。

### 関連度判定の書き方

判定は `papers.yaml` の `categories.<id>.relevance` に書き、コードには分野ごとの判定を持たない。書き方は 2 つ。

- **語の組**（`groups`）：各グループから 1 語でも当たれば 1 点。画面の「設定 → 研究テーマ → 分類」でも直せる
- **規則**（`terms`・`rules`）：語の一覧に名前を付け、「題名にある」「題名と要旨で n 回以上出る」を `all`・`any`・`not` で組み合わせ、上から順に最初に当たった規則の点数にする。先に消す言い回し（`ignore`、例：political climate）も書ける。書き方は [`src/filter/relevance.ts`](../packages/papers/src/filter/relevance.ts) の冒頭、例は [examples/themes/climate-misinformation/papers.yaml](../examples/themes/climate-misinformation/papers.yaml)

以前は作者のテーマの判定を `preset`（`filter/presets.ts`）としてコードに持っていた。2026-12 に規則に書き直して消した（手元の論文と合成した文あわせて約 3 万件で、点数・通過とも以前と同じになることを確かめた）。`preset` を書いた設定は、書き換え方を言って止まる。

### 関連度判定の方針：収集は広く、絞り込みは画面で

以下は作者のテーマ（気候×偽情報）の規則を決めたときの記録。収集時の判定は**広く取る**設計にしてある。

きっかけは 2026-09-27 の実測である。キーワード判定が落とした論文 155 件を標本として保存し、上位 32 件を人手で確かめたところ、**29 件（91%）が「本来読むべきだった」**という判定になった。落とされていたものには以下が含まれる。

- Growing polarization around climate change on social media（*Nature Climate Change*）
- The echo chamber effect on social media（*PNAS*）
- Psychological inoculation improves resilience against misinformation（*Science Advances*）
- Discourses of climate delay

原因は語彙不足だけではなく、判定の論理にあった。旧実装は `climate-misinformation` カテゴリに「**気候 かつ 誤情報**」を要求していたため、

- 誤情報の機序や対抗手段を扱う文献（気候に触れない）
- 気候の言説・分極・合意・遅延論を扱う文献（誤情報と名指さない）

が両方とも落ちていた。現在は次の順で判断する。

1. 気候 × 誤情報 → 本命（スコア 3、タイトルに気候が無ければ 2）
2. 誤情報そのものを扱う → 通す（スコア 2）
3. 気候をめぐる言説（分極・エコーチェンバー・合意・否定論・遅延論・コミュニケーション）→ 通す
4. 情報環境の構造そのもの（エコーチェンバー・フィルターバブル・分極 × オンライン媒体）→ 通す
5. どれにも当たらない → 落とす

**この変更は再現率と引き換えに適合率を落としている。** 手元の正解データで測ると、取りこぼし 29 件のうち 21 件（72%）を救済できる一方、過去に人手で却下した 11 件は落とせなくなった。

それでもこの方針を採るのは、**誤りの代償が非対称**だからである。見逃した文献は二度と目に入らないが、余計に入った文献は画面で却下すれば数秒で済む。収集器の役目は候補を集めることであり、絞り込みは画面での採用・却下（人手）に委ねる。

判定を変えたときは、次の 2 つの正解データで効果と副作用の両方を必ず測ること。

- `$FUMIKURA_DATA/papers/papers.json` の `queued`／`reviewed`／`rejected`（人手の判断）
- `$FUMIKURA_DATA/papers/rejected-sample.json` と `jev-labels.yaml`（落とした側の人手ラベル）

### 収集元（`sources`）

| 収集元 | 向いている分野 | 入れ方 | 鍵 |
| --- | --- | --- | --- |
| OpenAlex | 分野を問わない（査読論文が中心） | いつも使う | 任意（`OPENALEX_API_KEY`） |
| arXiv | 物理・数学・計算機科学などのプレプリント | 既定で使う（`arxiv.enabled: false` で止める） | 不要 |
| PubMed | 医学・生命科学。MeSH・`[tiab]` などの PubMed の書き方も使える | `pubmed.enabled: true` | 任意（`NCBI_API_KEY`） |
| Crossref | DOI のある論文全般。人文・社会科学に強いが要旨の無いものが多い（判定は題名だけで行うことになる） | `crossref.enabled: true`。本の章も探すなら `types` に `book-chapter` | 不要（`contact_email` を書くと優先される） |
| Semantic Scholar | 分野を問わない。`fields_of_study` で絞れる | `semanticscholar.enabled: true` | 事実上必要（鍵が無いと共有の枠が混んでいて断られることが多い。断られた検索語は「取得できなかったクエリ」に出し、ほかは続ける） |

arXiv はサーバーが混むと、回数を守っていても検索を断ります（429）。そのときは、その回の残りも含めて、arXiv の論文を OpenAlex から探します。`arxiv.categories` での分野の絞り込みは効かず、OpenAlex に載るまでの遅れもあります。

どの収集元から来た論文も、同じ関連度の判定にかけ、OpenAlex で被引用数・掲載誌・オープンアクセスの場所を埋める（enrich）。同じ論文は DOI と題名でまとめる。Semantic Scholar で arXiv にしかない論文は、arXiv の論文として扱う。

### 査読論文の比率（`sources`）

既定のまま収集すると **arXiv のプレプリントが大半を占めます**。実際、初期の71件は
54件が arXiv でした。先行研究として積み上げると査読論文がほぼ無い引用リストになるため、
収集元ごとに比率を制御します。

```yaml
sources:
  openalex:
    per_query: 40
    types: ["article", "review"]              # preprint を除外
    source_types: ["journal", "conference"]   # リポジトリ収載を除外
  arxiv:
    per_query: 5
    enabled: true                             # false で arXiv を完全に止める
```

`types` を指定しないと OpenAlex は preprint も返します（フィルタ無しでは検索結果に
preprint とリポジトリ収載が2〜3割混ざります）。`source_types` は Zenodo・Figshare・
大学リポジトリを弾くために効きます。

掲載先の判定は [`src/validate/venue-tier.ts`](../packages/papers/src/validate/venue-tier.ts) が行い、
UI に「査読なし／査読あり／査読あり・併設／査読あり・上位」として出ます。
**「上位」は被引用数の閾値ではなく `guardrails.yaml` の `venues.notable` 名簿で決めます。**
被引用系の数値は分野をまたぐと格の指標にならないためです（JAIS は 0.18、
Physics Reports は 14.59 で、閾値では逆転します）。

```bash
bun run validate   # papers.json 検証 + validate-report.md
bun test           # ガードレール単体テスト
```


## 参照 API

- [OpenAlex Works API](https://docs.openalex.org/api-entities/works)
- [arXiv API](https://info.arxiv.org/help/api/index.html)
