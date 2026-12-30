"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { railItem } from "../rail-item";
import { openCommandPalette } from "./CommandPalette";

/** 柱の「検索」。押しても ⌘K（Ctrl+K）でも同じ窓が開く */
export function CommandButton() {
  // キーの表示は描画のあとで決める（サーバの描画とずれないように）
  const [mac, setMac] = useState<boolean | null>(null);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.userAgent)), []);
  return (
    <button
      type="button"
      onClick={openCommandPalette}
      aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
      title={mac === null ? "検索・AI に聞く" : `検索・AI に聞く（${mac ? "⌘K" : "Ctrl+K"}）`}
      aria-label="検索・AI に聞く"
      className={railItem}
    >
      <Search aria-hidden />
      <span className="hidden whitespace-nowrap md:inline">検索・AI</span>
    </button>
  );
}
