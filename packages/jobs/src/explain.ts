// ログから、結果の一言を作る（docs/gui-design.md §2.1）。
// よくある失敗（鍵が無い・鍵が違う・通信できない）は言い換え、それ以外はログの最後の行をそのまま使う。

// 色の制御文字を外す
const ANSI = /\u001b\[[0-9;]*m/g;

const RULES: { test: RegExp; say: string }[] = [
  { test: /論文の検索語がまだありません/, say: "論文の検索語がまだありません。「設定」の「研究テーマ」で入力してください" },
  { test: /使う収集元の検索語がありません/, say: "使う収集元の検索語がありません。「設定」の「研究テーマ」で、収集元を「使う」にするか、OpenAlex の検索語を入力してください" },
  { test: /\b([A-Z][A-Z0-9_]*_(?:KEY|TOKEN|PASSWORD|URL|HANDLE))\b[^\n]*(?:無い|ありません|not set|missing)/, say: "API キー（$1）が設定されていません。「設定」で入力してください" },
  { test: /\b(?:401|403)\b|Unauthorized|Forbidden|invalid[_ ]?token|認証/i, say: "API キーが間違っているか、期限が切れています。「設定」で入力し直してください" },
  { test: /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|Unable to connect|socket connection was closed|timed out|ENETUNREACH|network (?:error|is unreachable)|NetworkError|通信/i, say: "インターネットに接続できませんでした。接続を確認してからやり直してください" },
  { test: /\b429\b|rate limit|Too Many Requests/i, say: "接続先のサービスの利用回数が上限に達しました。時間をおいてやり直してください" },
  // 標準出力と標準エラーは届く順が前後するので、最後の行に頼らずに拾う
  { test: /(論文の収集に失敗しました[^\n]*)/, say: "$1" },
];

export function lastLine(text: string): string | null {
  const lines = text
    .replace(ANSI, "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  return lines.at(-1) ?? null;
}

/**
 * ログの行から、検索語・論文の題名・フォロー中の人の名前を外す（題名の Forbidden や検索語の「通信」を、失敗の原因と取り違えないように）。
 * 行の形は candidates の send.ts、papers の cli.ts・sources/openalex.ts・network/fetch.ts が書くもの
 */
function withoutUserText(line: string): string {
  if (/^\s*- |^(?:OK|--) /.test(line)) return "";
  if (/^\[collect\] (?:OpenAlex|arXiv|PubMed|Crossref|Semantic Scholar|フォロー（[^）]*）): /.test(line)) return "";
  return line
    .replace(/^\[collect\] skip (?:".*"(?: \(page \d+\))?|フォロー .*?): /, "[collect] skip: ")
    .replace(/^(\[collect\] \d+ for )".*"/, "$1")
    .replace(/^!! .*: /, "!! ");
}

/** 失敗したときの一言。ログの最後の 40 行から探す */
export function explainFailure(text: string): string {
  const tail = text.replace(ANSI, "").split(/\r?\n/).map(withoutUserText).filter(Boolean).slice(-40).join("\n");
  for (const r of RULES) {
    const m = tail.match(r.test);
    if (m) return r.say.replace("$1", m[1] ?? "");
  }
  return lastLine(text)?.slice(0, 300) ?? "失敗しました。ログを確認してください";
}

/** 成功したときの一言（ログの最後の行） */
export function explainSuccess(text: string): string | null {
  return lastLine(text)?.slice(0, 300) ?? null;
}
