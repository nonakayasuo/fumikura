import { cn } from "./ui/cn";

/** 柱に並ぶ項目の形。開いている画面は、題簽（表紙に貼る白い紙）のように白く抜く */
export const railItem = cn(
  "flex cursor-pointer items-center justify-center gap-1.5 rounded-card-sm px-2.5 py-2 text-[0.78rem] leading-none font-semibold text-rail-ink no-underline outline-none transition-colors",
  "hover:bg-white/12 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70",
  "md:w-[68px] md:flex-col md:px-1 md:py-2.5 md:text-[0.72rem] [&_svg]:size-[18px] md:[&_svg]:size-5",
);
