// 要旨を翻訳できる言語。画面（クライアント）からも読むので、fs などを import しない

export const LANGUAGES = [
  { code: "ja", label: "日本語", english: "Japanese" },
  { code: "en", label: "英語", english: "English" },
  { code: "zh-Hans", label: "中国語（簡体字）", english: "Simplified Chinese" },
  { code: "zh-Hant", label: "中国語（繁体字）", english: "Traditional Chinese" },
  { code: "ko", label: "韓国語", english: "Korean" },
  { code: "fr", label: "フランス語", english: "French" },
  { code: "de", label: "ドイツ語", english: "German" },
  { code: "es", label: "スペイン語", english: "Spanish" },
  { code: "pt", label: "ポルトガル語", english: "Portuguese" },
  { code: "it", label: "イタリア語", english: "Italian" },
  { code: "ru", label: "ロシア語", english: "Russian" },
] as const;

export type LangCode = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LANG: LangCode = "ja";

export function isLang(v: unknown): v is LangCode {
  return LANGUAGES.some((l) => l.code === v);
}

export function language(code: LangCode): (typeof LANGUAGES)[number] {
  return LANGUAGES.find((l) => l.code === code) as (typeof LANGUAGES)[number];
}
