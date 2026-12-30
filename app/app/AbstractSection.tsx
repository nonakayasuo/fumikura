"use client";

import { DEFAULT_LANG, LANGUAGES, isLang, language, type LangCode } from "@fumikura/papers/translate/languages";
import type { Translations } from "@fumikura/papers/store/translations";
import { Languages } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { FilterSelect } from "./ui/select";

const KEY = "fumikura-translate-lang";

/** 翻訳先の言語。選んだものをブラウザに覚え、次の論文でも使う */
export function useTranslateLang(): [LangCode, (l: LangCode) => void] {
  const [lang, setLang] = useState<LangCode>(DEFAULT_LANG);
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(KEY);
      if (isLang(v)) setLang(v);
    } catch {
      // 使えない
    }
  }, []);
  return [
    lang,
    (l) => {
      setLang(l);
      try {
        window.localStorage.setItem(KEY, l);
      } catch {
        // 覚えられなくても、開いているあいだは使える
      }
    },
  ];
}

/** 論文の要旨と、翻訳（言語を選んで「翻訳」）。翻訳済みの言語を選ぶと、すぐ訳文に替わる */
export function AbstractSection({
  abstract,
  translations,
  lang,
  onLang,
  translating,
  onTranslate,
}: {
  abstract: string;
  translations: Translations;
  lang: LangCode;
  onLang: (l: LangCode) => void;
  /** この論文を、いま選んでいる言語に翻訳している途中か */
  translating: boolean;
  onTranslate: () => void;
}) {
  const translated = translations[lang]?.trim();
  return (
    <section className="mt-4 max-w-[74ch] border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-[0.8rem] font-bold text-ink3">要旨{translated ? `（${language(lang).label}訳）` : "（原文）"}</h3>
        <FilterSelect
          label="翻訳する言語"
          prefix="翻訳先"
          value={lang}
          onValueChange={(v) => isLang(v) && onLang(v)}
          options={LANGUAGES.map((l) => ({ value: l.code, label: l.label }))}
          className="min-h-9"
        />
        {!translated && (
          <Button onClick={onTranslate} disabled={translating} aria-busy={translating}>
            <Languages aria-hidden className={translating ? "animate-pulse" : undefined} />
            {translating ? "翻訳中" : "翻訳"}
          </Button>
        )}
      </div>
      <p lang={translated ? lang : undefined} className="mt-1.5 text-[0.92rem] leading-[1.9] whitespace-pre-line text-ink">
        {translated || abstract}
      </p>
      {translated && (
        <details className="mt-3">
          <summary className="cursor-pointer text-[0.8rem] font-semibold text-ink2 hover:text-accent">原文を読む</summary>
          <p className="mt-1.5 text-[0.86rem] leading-[1.75] text-ink2">{abstract}</p>
        </details>
      )}
    </section>
  );
}
