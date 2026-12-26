"use client";

import { Flag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushPlaytest, record, recordView, startPlaytestRecorder } from "@/lib/playtestRecorder";
import type { GameSession } from "@/lib/types";

/** Records the visit and lets the player flag a moment. Only rendered on the playtest site. */
export function PlaytestTools({ view, session }: { view: string; session: GameSession | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const moment = useRef<Record<string, unknown>>({});

  useEffect(() => { void startPlaytestRecorder(); }, []);
  useEffect(() => { recordView(view); }, [view]);

  function open() {
    const last = session?.activeMessages.at(-1);
    moment.current = { flaggedAt: Date.now(), campaignId: session?.id, turn: session?.turnCount, lastMessageId: last?.id, lastMessage: last?.prose.slice(-400), scrollY };
    setStatus("idle");
    dialog.current?.showModal();
  }

  async function send() {
    if (status !== "failed") record("flag", { ...moment.current, text: text.trim() });
    setStatus("saving");
    if (!await flushPlaytest()) { setStatus("failed"); return; }
    setText("");
    setStatus("saved");
    window.setTimeout(() => dialog.current?.close(), 700);
  }

  return <>
    <button type="button" className="button" onClick={open} aria-label="Flag this moment" title="Flag this moment">
      <Flag size={15} aria-hidden="true" /><span className="hidden lg:inline">Flag this</span>
    </button>
    <dialog ref={dialog} className="m-auto w-[min(92vw,28rem)] rounded-2xl border border-stone-700 bg-stone-950 p-5 text-stone-100 backdrop:bg-black/60" aria-labelledby="flag-title">
      <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
        <h2 id="flag-title" className="font-serif text-xl">Flag this moment</h2>
        <label htmlFor="flag-text" className="mt-2 block text-sm text-stone-300">What felt wrong, or right?</label>
        <textarea id="flag-text" maxLength={5000} className="field mt-2 min-h-28 w-full" value={text} disabled={status === "saving" || status === "failed"} onChange={(event) => setText(event.target.value)} autoFocus />
        <p role="status" className="mt-2 min-h-5 text-sm text-stone-300">{status === "saved" ? "Saved." : status === "failed" ? "Couldn’t save it yet. Check your connection and try again." : ""}</p>
        <div className="mt-2 flex justify-end gap-2">
          <button type="button" className="button" onClick={() => dialog.current?.close()}>Close</button>
          <button type="submit" className="button button-primary" disabled={status === "saving" || status === "saved"}>{status === "failed" ? "Try again" : "Save flag"}</button>
        </div>
      </form>
    </dialog>
  </>;
}
