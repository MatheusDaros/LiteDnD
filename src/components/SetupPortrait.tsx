"use client";

import { ImagePlus, Upload, UserRound } from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";
import { readPortraitUpload } from "./CharacterPortrait";

export function SetupPortrait({ portrait, onChange, onGenerate, canGenerate, locked }: {
  portrait?: string;
  onChange: (portrait?: string) => void;
  onGenerate: () => Promise<string | undefined>;
  canGenerate: boolean;
  locked: boolean;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<"upload" | "generate" | null>(null);
  const [error, setError] = useState("");

  async function prepare(file?: File) {
    if (pending || locked) return;
    setPending(file ? "upload" : "generate");
    setError("");
    try {
      const image = await (file ? readPortraitUpload(file) : onGenerate());
      if (image && fileInput.current) onChange(image);
    } catch (failure) {
      setError(file && failure instanceof Error ? failure.message : "Could not generate a portrait. Check your image model or upload one instead.");
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-labelledby="setup-portrait-title" className="journal-card mt-4 flex items-center gap-4">
      <div className="relative grid h-24 w-20 shrink-0 place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500">
        {portrait ? <Image src={portrait} fill unoptimized sizes="80px" className="object-cover" alt="Your character’s reference portrait" />
          : <UserRound size={27} aria-hidden="true" />}
      </div>
      <div className="min-w-0 flex-1">
        <h2 id="setup-portrait-title" className="font-serif text-lg">Character Portrait <span className="ml-1 font-sans text-xs text-stone-400">Optional</span></h2>
        <p className="mt-1 text-xs text-stone-400">Use a reference picture to keep your character recognizable across scenes.</p>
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
        <input ref={fileInput} className="hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Upload character portrait"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void prepare(file);
          }} />
        {pending && <p role="status" className="mt-2 text-xs text-stone-400">{pending === "upload" ? "Preparing image…" : "Generating portrait…"}</p>}
        {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
      </div>
    </section>
  );
}
