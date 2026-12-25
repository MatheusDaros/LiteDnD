"use client";

import { Check, Copy, Download, ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameSession } from "@/lib/types";
import { buildFeedbackReport, feedbackIssueUrl } from "@/lib/feedbackReport";

export function FeedbackPanel({ session, onClose }: { session: GameSession | null; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [feedback, setFeedback] = useState("");
  const [includeTranscript, setIncludeTranscript] = useState(true);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const report = useMemo(() => buildFeedbackReport({
    feedback,
    session,
    includeTranscript,
    userAgent: typeof navigator === "undefined" ? "unknown" : navigator.userAgent,
  }), [feedback, session, includeTranscript]);

  async function copyReport(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(report);
      setCopied(true);
      setCopyFailed(false);
      return true;
    } catch {
      return false;
    }
  }

  async function copyAndOpen() {
    if (await copyReport()) {
      window.open(feedbackIssueUrl, "_blank", "noopener");
    } else {
      setCopyFailed(true);
    }
  }

  function download() {
    const blob = new Blob([report], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `litednd-feedback-${new Date().toISOString().slice(0, 10)}.md`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-lg" aria-labelledby="feedback-title" onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      <div className="grid gap-4 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3">
          <h3 id="feedback-title" className="eyebrow">Feedback &amp; bug report</h3>
          <button type="button" className="icon-button" aria-label="Close feedback" onClick={() => dialog.current?.close()}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <label className="grid gap-2 text-sm text-stone-300">
          What happened, or what would you like to see?
          <textarea className="field min-h-24 w-full resize-y" value={feedback} autoFocus maxLength={2000}
            placeholder="Describe the bug or feedback…" onChange={(event) => setFeedback(event.target.value)} />
        </label>
        {session && <label className="flex items-center gap-2 text-sm text-stone-300">
          <input type="checkbox" checked={includeTranscript} onChange={(event) => setIncludeTranscript(event.target.checked)}
            className="size-4 accent-amber-400" />
          Include recent transcript excerpt (last messages, trimmed)
        </label>}
        <p className="text-xs leading-relaxed text-stone-500">
          The report bundles your message with recent generation costs, client errors, and campaign metadata — everything stays on your device until you paste it into a GitHub issue yourself.
        </p>
        <details className="rounded-lg border border-stone-800 bg-stone-950/60">
          <summary className="cursor-pointer px-3 py-2 text-xs text-stone-400">Preview report ({report.length.toLocaleString()} chars)</summary>
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap px-3 pb-3 pt-1 text-[11px] leading-relaxed text-stone-400">{report}</pre>
        </details>
        {copyFailed && <p className="rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 text-xs text-red-200" role="alert">Clipboard access was denied — use Download instead, or copy the preview manually.</p>}
        <div className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <button type="button" className="button shrink-0 justify-center whitespace-nowrap" onClick={download}><Download size={14} aria-hidden="true" /> Download</button>
          <button type="button" className="button shrink-0 justify-center whitespace-nowrap" onClick={() => void copyReport()}>
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />} {copied ? "Copied" : "Copy report"}
          </button>
          <button type="button" className="button button-primary shrink-0 justify-center whitespace-nowrap" onClick={() => void copyAndOpen()}>
            <ExternalLink size={14} aria-hidden="true" /> Copy &amp; open issue
          </button>
        </div>
      </div>
    </dialog>
  );
}
