"use client";

import { ImagePlus, Images, LoaderCircle, Upload, UserRound } from "lucide-react";
import { useRef, useState } from "react";
import type { CharacterFacts } from "@/lib/types";
import { useStoredImage } from "./useStoredImage";
import { ExpandablePortrait } from "./ExpandablePortrait";

export type SavePortrait = (characterId: string, file?: File) => Promise<void>;

export async function readPortraitUpload(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG, or WebP image under 10 MB.");
  }
  const image = await createImageBitmap(file).catch(() => { throw new Error("This image could not be opened."); });
  try {
    const scale = Math.min(1, 768 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not prepare the image.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.88);
  } finally {
    image.close();
  }
}

export function CharacterPortrait({ character, savePortrait, generateTurnarounds, locked, turnaroundPending = false }: {
  character: CharacterFacts;
  savePortrait: SavePortrait;
  generateTurnarounds?: (characterId: string) => Promise<void>;
  locked: boolean;
  turnaroundPending?: boolean;
}) {
  const image = useStoredImage(character.referenceImageId);
  const upload = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const hasAnchor = Boolean(character.visualAnchor?.trim());

  async function save(file?: File) {
    setPending(true);
    setError("");
    try {
      await savePortrait(character.id, file);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The portrait could not be saved.");
    } finally {
      setPending(false);
    }
  }

  const [turnaroundError, setTurnaroundError] = useState("");

  async function makeTurnarounds() {
    if (!generateTurnarounds || turnaroundPending) return;
    setTurnaroundError("");
    try {
      await generateTurnarounds(character.id);
    } catch (failure) {
      setTurnaroundError(failure instanceof Error ? failure.message : "The reference views could not be generated.");
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-stone-700/60 pb-3">
      {image ? <ExpandablePortrait src={image} alt={`Reference portrait of ${character.name}`} sizes="84px"
          className="relative grid size-21 shrink-0 place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500" />
        : <div className="relative grid size-21 shrink-0 place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500">
          <UserRound size={26} aria-hidden="true" />
        </div>}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-stone-200">{image ? "Reference portrait" : "No reference portrait"}</p>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <button type="button" className="button px-2! text-xs!" disabled={locked || pending} onClick={() => void save()}>
            <ImagePlus size={13} aria-hidden="true" /> Generate portrait
          </button>
          <button type="button" className="button px-2! text-xs!" disabled={locked || pending} onClick={() => upload.current?.click()}>
            <Upload size={13} aria-hidden="true" /> Upload
          </button>
          <input ref={upload} type="file" accept="image/jpeg,image/png,image/webp" aria-label={`Upload portrait of ${character.name}`}
            className="hidden" onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void save(file);
            }} />
        </div>
        {pending ? <p role="status" className="mt-2 text-xs text-stone-300">Saving portrait…</p>
          : !hasAnchor && <p className="mt-2 text-xs text-stone-400">Without a visual anchor, generation uses the current scene context.</p>}
        {error && <p role="alert" className="mt-2 text-xs text-rose-300">{error}</p>}
      </div>
      <div className="w-full">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm font-medium text-stone-200">Full-body reference views</p>
          {generateTurnarounds ? <button type="button" className="button px-2! text-xs!" disabled={locked || pending || turnaroundPending || !character.referenceImageId}
            title={character.referenceImageId ? "Generate front, front-side, and side-back views" : "Generate or upload a portrait first — reference views build on it"}
            onClick={() => void makeTurnarounds()}>
            {turnaroundPending ? <LoaderCircle size={13} className="animate-spin" aria-hidden="true" /> : <Images size={13} aria-hidden="true" />}
            {turnaroundPending ? "Generating reference views…" : character.turnaroundImageIds?.length ? "Regenerate views" : "Generate views"}
          </button> : null}
        </div>
        {turnaroundPending ? <p role="status" className="mt-2 text-xs text-stone-300">Generating reference views…</p> : null}
        {turnaroundError && <p role="alert" className="mt-2 text-xs text-rose-300">{turnaroundError}</p>}
        {character.turnaroundImageIds?.length ? <div className="mt-2 flex snap-x snap-mandatory gap-2 overflow-x-auto pb-1">
          {character.turnaroundImageIds.map((id, index) => <TurnaroundThumb key={id} imageId={id} name={character.name} view={["front", "front-side", "side-back"][index] ?? `view ${index + 1}`} />)}
        </div> : <p className="mt-1.5 text-xs text-stone-500">Reference views keep the whole body — wardrobe, build, gear — consistent in scene art.</p>}
      </div>
    </div>
  );
}

function TurnaroundThumb({ imageId, name, view }: { imageId: string; name: string; view: string }) {
  const image = useStoredImage(imageId);
  if (!image) return null;
  return <ExpandablePortrait src={image} alt={`${view} reference view of ${name}`} sizes="72px"
    className="relative grid size-18 shrink-0 snap-start place-items-center overflow-hidden rounded-lg border border-stone-700 bg-stone-950/45 text-stone-500" />;
}
