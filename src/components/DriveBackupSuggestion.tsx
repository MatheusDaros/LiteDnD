"use client";

import { ChevronRight, Cloud } from "lucide-react";

export function DriveBackupSuggestion({ onOpenSettings }: {
  onOpenSettings: () => void;
}) {
  return <section className="mt-4 overflow-hidden rounded-xl border border-stone-800/80 bg-[#211d18]/80 transition-colors hover:border-amber-400/30" aria-labelledby="drive-backup-suggestion-title">
    <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={onOpenSettings}>
      <span className="brand-mark flex size-9 shrink-0 items-center justify-center">
        <Cloud size={16} strokeWidth={1.8} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span id="drive-backup-suggestion-title" className="block text-sm font-semibold text-stone-100">Google Drive backup</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-stone-400">
          Optional protection across devices. Manage backup and encrypted key sync in Settings.
        </span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-200">
        Settings <ChevronRight size={14} aria-hidden="true" />
      </span>
    </button>
  </section>;
}
