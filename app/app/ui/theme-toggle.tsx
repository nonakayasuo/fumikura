"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { railItem } from "../rail-item";
import { cn } from "./cn";

export type ThemeMode = "system" | "light" | "dark";
type Mode = ThemeMode;
const KEY = "rd-theme";
/** 配色を変えたことをほかの部品（ThemeToggle）に知らせるイベント */
const EVENT = "rd-theme-change";
const NEXT: Record<Mode, Mode> = { system: "light", light: "dark", dark: "system" };
export const THEME_LABEL: Record<Mode, string> = { system: "システムに合わせる", light: "ライト", dark: "ダーク" };
/** 柱に出す短い名前 */
const SHORT: Record<Mode, string> = { system: "自動", light: "ライト", dark: "ダーク" };
const LABEL = THEME_LABEL;

/**
 * <head> で最初の描画の前に流す。保存した配色（無ければ OS の設定）で html に dark を付け、白く光るのを防ぐ。
 * ThemeToggle と同じ判定なので、変えるときは両方を変える。
 */
export const THEME_SCRIPT = `(function(){try{var t=localStorage.getItem("${KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

function apply(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** 配色を決めて覚える（ThemeToggle のボタンと ⌘K の両方から呼ぶ） */
export function setThemeMode(mode: Mode) {
  if (mode === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, mode);
  window.dispatchEvent(new CustomEvent<Mode>(EVENT, { detail: mode }));
}

/** 配色の切り替え。押すたびに OS に合わせる → 昼 → 夜 と回る */
export function ThemeToggle({ className }: { className?: string }) {
  // 保存した値は描画のあとで読む（サーバの描画とずれないように、最初は「OS に合わせる」で出す）
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") setMode(saved);
    const onChange = (e: Event) => setMode((e as CustomEvent<Mode>).detail);
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);

  // OS に合わせているあいだは、OS の切り替えにも付いていく
  useEffect(() => {
    apply(mode);
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode]);

  function cycle() {
    setThemeMode(NEXT[mode]);
  }

  const Icon = mode === "dark" ? Moon : mode === "light" ? Sun : Monitor;
  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`配色：${LABEL[mode]}（押すと「${LABEL[NEXT[mode]]}」に切り替え）`}
      title={`配色：${LABEL[mode]}`}
      className={cn(railItem, className)}
    >
      <Icon aria-hidden />
      <span className="hidden md:inline">{SHORT[mode]}</span>
    </button>
  );
}
