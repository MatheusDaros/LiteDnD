"use client";

import { ImagePlus, Upload, UserRound } from "lucide-react";
import { InfoTip } from "./InfoTip";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { describeTurnFailure } from "@/lib/turnFailure";
import { readPortraitUpload } from "./CharacterPortrait";
import { ExpandablePortrait } from "./ExpandablePortrait";

export function SetupPortrait({ portrait, onChange, onGenerate, onTweak, onPendingChange, canGenerate, locked }: {
  portrait?: string;
  onChange: (portrait?: string) => void;
  onGenerate: () => Promise<string | undefined>;
  onTweak: (instruction: string) => Promise<string | undefined>;
  onPendingChange: (pending: boolean) => void;
  canGenerate: boolean;
  locked: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"upload" | "generate" | "tweak" | null>(null);
  const [tweak, setTweak] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    onPendingChange(Boolean(pending));
  }, [pending, onPendingChange]);

  async function prepare(file?: File) {
    if (pending || locked) return;
    setPending(file ? "upload" : "generate");
    setError("");
    try {
      const image = await (file ? readPortraitUpload(file) : onGenerate());
      if (image && fileInput.current) {
        onChange(image);
        setTweak("");
      }
    } catch (failure) {
      setError(file && failure instanceof Error ? failure.message : describeTurnFailure(failure, "The portrait could not be generated. Try again, or upload one instead."));
    } finally {
      setPending(null);
    }
  }

  async function revisePortrait(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const instruction = tweak.trim();
    if (!instruction || !portrait || pending || locked) return;
    setPending("tweak");
    setError("");
    try {
      const image = await onTweak(instruction);
      if (image) {
        onChange(image);
        setTweak("");
      }
    } catch (failure) {
      setError(describeTurnFailure(failure, "The portrait could not be changed. Try again, or ask for a simpler change."));
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-labelledby="setup-portrait-title" className="journal-card mt-4 flex items-center gap-4">
      {portrait ? <ExpandablePortrait src={portrait} alt="Your character’s reference portrait" sizes="80px"
          className="relative grid h-24 w-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500" />
        : <div className="relative grid h-24 w-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500">
          <UserRound size={27} aria-hidden="true" />
        </div>}
      <div className="min-w-0 flex-1">
        <h2 id="setup-portrait-title" className="font-serif text-lg">Character Portrait <span className="ml-1 font-sans text-xs text-stone-400">Optional</span> <InfoTip text="Use a reference picture to keep your character recognizable across scenes." /></h2>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" className="button px-2! text-xs!" disabled={!canGenerate || locked || Boolean(pending)} onClick={() => void prepare()}>
            <ImagePlus size={14} aria-hidden="true" /> {portrait ? "Regenerate portrait" : "Generate portrait"}
          </button>
          <button type="button" className="button px-2! text-xs!" disabled={locked || Boolean(pending)} onClick={() => fileInput.current?.click()}>
            <Upload size={14} aria-hidden="true" /> Upload
          </button>
          {portrait && <button type="button" className="subtle-button px-2 text-xs" disabled={locked || Boolean(pending)}
            onClick={() => { onChange(undefined); setError(""); }}>Remove</button>}
        </div>
        {portrait && <form className="mt-2 flex items-end gap-1.5" onSubmit={(event) => void revisePortrait(event)}>
          <label htmlFor="portrait-tweak" className="sr-only">Portrait tweak</label>
          <textarea id="portrait-tweak" rows={1} className="field field-sizing-content max-h-24 min-h-8 min-w-0 flex-1 resize-none overflow-y-auto px-2! py-1.5! text-xs!" value={tweak} disabled={locked || Boolean(pending)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (tweak.trim()) event.currentTarget.form?.requestSubmit();
            }}
            placeholder="Make the cloak darker…" onChange={(event) => setTweak(event.target.value)} />
          <button type="submit" className="button shrink-0 px-2! py-1.5! text-xs!" disabled={!tweak.trim() || locked || Boolean(pending)}>Tweak portrait</button>
        </form>}
        <input ref={fileInput} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload character portrait"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void prepare(file);
          }} />
        {pending && <p role="status" className="mt-2 text-xs text-stone-400">{pending === "upload" ? "Preparing image…" : pending === "tweak" ? "Tweaking portrait…" : "Generating portrait…"}</p>}
        {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
      </div>
    </section>
  );
}
