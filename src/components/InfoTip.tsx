"use client";

import { Info } from "lucide-react";
import { useId, useState } from "react";

/** Explanatory microcopy as an on-demand tooltip instead of permanent clutter:
 *  hover/focus reveals on desktop, tap toggles on touch. */
export function InfoTip({ text, label = "More information" }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <span className="group/tip relative inline-flex align-middle">
      <button type="button" aria-label={label} aria-expanded={open} aria-describedby={tipId}
        className="grid size-4 place-items-center rounded-full text-stone-500 transition-colors hover:text-amber-200 focus-visible:text-amber-200"
        onClick={() => setOpen((current) => !current)}
        onBlur={() => setOpen(false)}>
        <Info size={13} aria-hidden="true" />
      </button>
      <span role="tooltip" id={tipId}
        className={`absolute bottom-full left-1/2 z-30 mb-1.5 w-52 -translate-x-1/2 rounded-lg border border-stone-700 bg-stone-900/95 px-2.5 py-2 text-xs leading-snug text-stone-300 shadow-xl shadow-black/40 ${open ? "block" : "hidden group-hover/tip:block group-focus-within/tip:block"}`}>
        {text}
      </span>
    </span>
  );
}
