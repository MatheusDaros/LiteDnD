"use client";

import { AudioLines, LoaderCircle, Music, Pause, Play, Sparkles, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { musicMoodForGmTick } from "@/lib/audio";
import { activeDanger } from "@/lib/danger";
import { loadAudioAsset } from "@/lib/storage";
import { PLAYTEST } from "@/lib/playtest";
import type { GameSession, MusicMood } from "@/lib/types";

const moodLabels: Record<MusicMood, string> = { calm: "Exploration", tension: "Tension" };
const moods: MusicMood[] = ["calm", "tension"];

export function WorldMusicPanel({ session, open, generating, error, musicModel, onGenerate, onClose, onMissingAsset }: {
  session: GameSession;
  open: boolean;
  generating: Partial<Record<MusicMood, boolean>>;
  error?: string;
  musicModel: string;
  onGenerate: () => void;
  onClose: () => void;
  onMissingAsset: (themeId: string) => void;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const sources = useRef(new Map<string, string>());
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [playing, setPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const [volume, setVolume] = useState(0.42);
  const [selection, setSelection] = useState<"auto" | MusicMood>("auto");
  const missingAssetCallback = useRef(onMissingAsset);

  useEffect(() => {
    missingAssetCallback.current = onMissingAsset;
  }, [onMissingAsset]);

  const themes = useMemo(() => session.musicThemes ?? [], [session.musicThemes]);
  const storyMood = activeDanger(session) ? "tension" : musicMoodForGmTick(session.activeMessages.findLast(({ role }) => role === "gm")?.gmTick);
  const selectedMood = selection === "auto" ? storyMood : selection;
  const selectedTheme = themes.find(({ mood }) => mood === selectedMood) ?? themes[0];
  const missing = moods.filter((mood) => !themes.some((theme) => theme.mood === mood));
  const busy = moods.some((mood) => generating[mood]);

  useEffect(() => {
    let cancelled = false;
    for (const theme of themes) {
      if (sources.current.has(theme.assetId)) continue;
      void loadAudioAsset(theme.assetId).then((dataUrl) => {
        if (dataUrl) {
          sources.current.set(theme.assetId, dataUrl);
          if (!cancelled) setReady((current) => ({ ...current, [theme.assetId]: true }));
        } else if (!cancelled) {
          missingAssetCallback.current(theme.id);
        }
      }).catch(() => {
        if (!cancelled) setPlaybackError("Saved music could not be loaded from browser storage.");
      });
    }
    return () => { cancelled = true; };
  }, [themes]);

  useEffect(() => {
    const element = audio.current;
    if (element) element.volume = volume;
  }, [volume]);

  useEffect(() => {
    const element = dialog.current;
    if (open && element && !element.open) element.showModal();
  }, [open]);

  useEffect(() => {
    const element = audio.current;
    if (!playing || !element || !selectedTheme) return;
    const source = sources.current.get(selectedTheme.assetId);
    if (!source || element.src === source) return;
    element.src = source;
    void element.play().catch(() => {
      setPlaying(false);
      setPlaybackError("The browser blocked music playback. Press play again.");
    });
  }, [playing, selectedTheme]);

  async function togglePlayback() {
    const element = audio.current;
    if (!element || !selectedTheme) return;
    if (playing) {
      element.pause();
      setPlaying(false);
      return;
    }
    setPlaybackError("");
    let source = sources.current.get(selectedTheme.assetId);
    let storageFailed = false;
    if (!source) {
      try {
        source = await loadAudioAsset(selectedTheme.assetId) ?? undefined;
      } catch {
        storageFailed = true;
      }
      if (source) {
        sources.current.set(selectedTheme.assetId, source);
        setReady((current) => ({ ...current, [selectedTheme.assetId]: true }));
      }
    }
    if (storageFailed) {
      setPlaybackError("Saved music could not be loaded from browser storage. Try again.");
      return;
    }
    if (!source) {
      setPlaybackError("This theme audio was missing in browser storage. You can generate it again.");
      onMissingAsset(selectedTheme.id);
      return;
    }
    if (element.src !== source) element.src = source;
    element.volume = volume;
    try {
      await element.play();
      setPlaying(true);
    } catch {
      setPlaybackError("The browser blocked music playback. Press play again.");
    }
  }

  const selectedReady = selectedTheme ? Boolean(ready[selectedTheme.assetId]) : false;
  const costNote = PLAYTEST ? "On this test site, music is made with Lyria 3 Clip Preview (about $0.04 per theme)."
    : musicModel === "lyria-4"
    ? "Music generation uses your Google key. Lyria 4 is paid-tier (about $0.10 per generated theme)."
    : musicModel === "lyria-3-clip-preview"
      ? "Music generation uses your Google key with the lighter Lyria 3 Clip Preview model selected in Settings."
      : "Music generation uses your Google key and the music model selected in Settings.";

  return <>
    <audio ref={audio} hidden loop preload="auto" onEnded={() => setPlaying(false)} onError={() => {
      setPlaying(false);
      setPlaybackError("This theme could not be played in the browser.");
    }} />
    {open && <dialog ref={dialog} className="music-dialog" aria-labelledby="world-music-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow flex items-center gap-1.5"><Music size={13} aria-hidden="true" /> World score</p>
          <h2 id="world-music-title" className="mt-1 font-serif text-xl leading-tight">Themes for this world</h2>
        </div>
        <button type="button" className="icon-button size-8 max-sm:size-10" aria-label="Close music panel" autoFocus onClick={onClose}><X size={15} aria-hidden="true" /></button>
      </div>

      {themes.length ? <div className="mt-3 space-y-3">
        <div className="flex items-center gap-2.5">
          <button type="button" className="button button-primary size-10 rounded-full! p-0!" disabled={!selectedTheme || busy} onClick={() => void togglePlayback()}
            aria-label={playing ? "Pause world music" : "Play world music"}>
            {playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-stone-200">
              {selectedTheme ? moodLabels[selectedTheme.mood] : "No theme"} {selection === "auto" && <span className="text-stone-400">· auto</span>}
            </p>
            <p className="text-xs text-stone-400">{selectedReady ? "Ready" : busy ? "Generating…" : "Loading…"} · follows the story tension</p>
          </div>
          {playing && <AudioLines size={17} className="accent motion-safe:animate-pulse" aria-hidden="true" />}
        </div>

        <div className="grid grid-cols-3 gap-1 rounded-lg border border-stone-800 bg-stone-950/45 p-1 text-xs" aria-label="Music mood">
          {(["auto", ...moods] as const).map((mood) => {
            const unavailable = mood !== "auto" && !themes.some((theme) => theme.mood === mood);
            return <button key={mood} type="button" disabled={unavailable}
              className={`min-h-10 rounded-md px-2 py-1.5 capitalize transition disabled:opacity-35 ${selection === mood ? "bg-amber-400/15 text-amber-200" : "text-stone-400 hover:bg-stone-800 hover:text-stone-200"}`}
              onClick={() => setSelection(mood)}>
              {mood === "auto" ? "Auto" : moodLabels[mood].split(" ")[0]}
            </button>;
          })}
        </div>

        <label className="flex items-center gap-2 text-xs text-stone-400">
          <Volume2 size={14} aria-hidden="true" />
          <input type="range" min="0" max="1" step="0.01" value={volume} aria-label="Music volume"
            className="h-10 flex-1 accent-amber-300" onChange={(event) => setVolume(Number(event.target.value))} />
        </label>
      </div> : <p className="mt-3 text-sm leading-relaxed text-stone-400">
        Generate two reusable instrumental themes shaped by this world: one for exploration and one for tension. They are stored in this browser and can follow the story mood.
      </p>}

      {missing.length > 0 && <div className="mt-3 border-t border-stone-800 pt-3">
        <button type="button" className="button button-primary w-full" disabled={busy} onClick={onGenerate}>
          {busy ? <LoaderCircle className="motion-safe:animate-spin" size={15} aria-hidden="true" /> : <Sparkles size={15} aria-hidden="true" />}
          {busy ? `Composing ${missing.map((mood) => moodLabels[mood].toLowerCase()).join(" + ")}…` : themes.length ? "Generate missing theme" : "Generate world themes"}
        </button>
        <p className="mt-2 text-xs leading-relaxed text-stone-500">{costNote}</p>
      </div>}
      {(error || playbackError) && <p role="alert" className="mt-3 text-xs leading-relaxed text-rose-300">{error || playbackError}</p>}
    </dialog>}
  </>;
}
