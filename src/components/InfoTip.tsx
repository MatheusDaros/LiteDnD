"use client";

import { Info } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

/** Explanatory microcopy as an on-demand tooltip instead of permanent clutter:
 *  hover/focus reveals on desktop, tap toggles on touch. */
export function InfoTip({ text, label = "More information", icon = <Info size={13} aria-hidden="true" />, align = "center" }: { text: string; label?: string; icon?: ReactNode; align?: "center" | "start" }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <span className="group/tip relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={tipId}
        className="grid size-4 place-items-center rounded-full text-stone-500 transition-colors hover:text-amber-200 focus-visible:text-amber-200"
        onClick={() => setOpen((current) => !current)}
        onBlur={() => setOpen(false)}>
        {icon}
      </button>
      <span role="tooltip" id={tipId}
        className={`absolute bottom-full z-30 mb-1.5 w-52 max-w-[calc(100vw-2rem)] ${align === "center" ? "left-1/2 -translate-x-1/2" : "left-0"} rounded-lg border border-stone-700 bg-stone-900/95 px-2.5 py-2 text-xs leading-snug text-stone-300 shadow-xl shadow-black/40 ${open ? "block" : "hidden group-hover/tip:block group-focus-within/tip:block"}`}>
        {text}
      </span>
    </span>
  );
}
