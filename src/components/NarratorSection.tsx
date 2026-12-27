"use client";

import { Check, Loader2, Plus, Sparkles, Trash2, UserRound } from "lucide-react";
import { describeTurnFailure } from "@/lib/turnFailure";
import { useState } from "react";
import { generateReferencePortrait } from "@/lib/geminiClient";
import { allNarrators, NARRATOR_AXIS_LABELS, type NarratorAxes, type NarratorPersona, type PlayerProfile } from "@/lib/narrator";
import { savePlayerProfile, saveSceneImage } from "@/lib/storage";
import { NARRATOR_VOICE_OPTIONS } from "@/lib/types";
import { useStoredImage } from "./useStoredImage";
import { usePlayerProfile } from "./usePlayerProfile";

const portraitSubjects: Record<string, string> = {
  "narrator-chronicler": "a composed middle-aged man with warm thoughtful eyes and a slight knowing smile, salt-and-pepper hair, casual tweed jacket over a plain tee",
  "narrator-wit": "a sharp-featured young woman with a crooked playful grin and one raised eyebrow, mischief in her eyes, casual denim shirt",
  "narrator-poet": "a serene east-asian woman in her thirties with a distant gentle gaze and a soft wistful half-smile, loose natural linen shirt",
  "narrator-blade": "a lean man in his forties with a small scar through one eyebrow and a direct unsmiling stare, quiet intensity, plain dark henley",
  "narrator-hangman": "a gaunt older man with heavy solemn eyes and deep lines, quiet gravity in his expression, dark plain sweater",
  "narrator-confidant": "a warm black woman in her fifties with kind crinkled eyes and a genuine inviting smile, soft knitted cardigan",
};

function NarratorPortrait({ persona, size = "size-12" }: { persona: NarratorPersona; size?: string }) {
  const custom = useStoredImage(`narrator-portrait-${persona.id}`);
  const url = custom ?? (persona.builtin ? `/narrators/${persona.id}.webp` : null);
  if (url) return <img src={url} alt="" className={`${size} shrink-0 rounded-full border border-stone-700 object-cover`} />;
  return <span className={`${size} grid shrink-0 place-items-center rounded-full border border-stone-700 bg-stone-800 text-stone-400`}><UserRound size={18} aria-hidden="true" /></span>;
}

function AxesSummary({ axes }: { axes: NarratorAxes }) {
  const parts = (Object.keys(NARRATOR_AXIS_LABELS) as (keyof NarratorAxes)[]).flatMap((axis) => {
    const value = axes[axis];
    if (value === 2) return [];
    const [low, high] = NARRATOR_AXIS_LABELS[axis];
    return [value < 2 ? low : high];
  });
  if (!parts.length) return <span className="text-[11px] text-stone-500">Balanced on every dial</span>;
  return <span className="text-[11px] text-stone-500">{parts.join(" · ")}</span>;
}

function AxisSlider({ axis, value, onChange }: { axis: keyof NarratorAxes; value: number; onChange: (next: number) => void }) {
  const [low, high] = NARRATOR_AXIS_LABELS[axis];
  return (
    <label className="grid gap-1">
      <span className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-stone-400">
        <span className={value < 2 ? "text-amber-200" : ""}>{low}</span>
        <span className="capitalize text-stone-600">{axis}</span>
        <span className={value > 2 ? "text-amber-200" : ""}>{high}</span>
      </span>
      <input type="range" min={0} max={4} step={1} value={value} aria-label={`${axis}: ${low} to ${high}`}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full accent-amber-400" />
    </label>
  );
}

function NarratorEditor({ draft, onChange, onSave, onCancel, onDelete, onGeneratePortrait, generatingPortrait, canGeneratePortrait }: {
  draft: NarratorPersona;
  onChange: (next: NarratorPersona) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete?: () => void;
  onGeneratePortrait: () => void;
  generatingPortrait: boolean;
  canGeneratePortrait: boolean;
}) {
  return (
    <div className="grid gap-3 rounded-xl border border-stone-700 bg-stone-950/40 p-3.5">
      <div className="flex items-start gap-3">
        <NarratorPortrait persona={draft} />
        <div className="grid min-w-0 flex-1 gap-2">
          <input className="field w-full min-w-0 px-2.5! py-1.5! text-sm" placeholder="Narrator name" value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })} aria-label="Narrator name" />
          <input className="field w-full min-w-0 px-2.5! py-1.5! text-xs" placeholder="One-line tagline" value={draft.tagline}
            onChange={(event) => onChange({ ...draft, tagline: event.target.value })} aria-label="Tagline" />
        </div>
        <button type="button" onClick={onGeneratePortrait} disabled={generatingPortrait || !canGeneratePortrait}
          className="btn-ghost inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs"
          title={canGeneratePortrait ? "Generate a portrait" : "Save an API key to generate portraits"}>
          {generatingPortrait ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Sparkles size={13} aria-hidden="true" />}
          Portrait
        </button>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {(Object.keys(NARRATOR_AXIS_LABELS) as (keyof NarratorAxes)[]).map((axis) => (
          <AxisSlider key={axis} axis={axis} value={draft.axes[axis]} onChange={(next) => onChange({ ...draft, axes: { ...draft.axes, [axis]: next } })} />
        ))}
      </div>
      <label className="grid gap-1 text-xs text-stone-400">Narration style: how they tell the story
        <textarea className="field min-h-20 w-full px-2.5! py-2! text-sm" value={draft.styleNotes} rows={3}
          onChange={(event) => onChange({ ...draft, styleNotes: event.target.value })} aria-label="Narration style notes" />
      </label>
      <label className="grid gap-1 text-xs text-stone-400">Chat personality: how they talk with you between turns
        <textarea className="field min-h-14 w-full px-2.5! py-2! text-sm" value={draft.chatNotes} rows={2}
          onChange={(event) => onChange({ ...draft, chatNotes: event.target.value })} aria-label="Chat personality notes" />
      </label>
      <label className="grid gap-1 text-xs text-stone-400">Narration voice
        <select className="field w-full min-w-0 px-2.5! py-2! text-sm" value={draft.ttsVoice}
          onChange={(event) => onChange({ ...draft, ttsVoice: event.target.value })} aria-label="Narration voice">
          {[...new Set([...NARRATOR_VOICE_OPTIONS.map(({ id }) => id), "Puck", "Fenrir", "Leda", "Alnilam", "Aoede", "Charon"])].map((voice) => (
            <option key={voice} value={voice}>{voice}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center justify-between gap-2">
        {onDelete ? <button type="button" onClick={onDelete} className="btn-ghost inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-red-300">
          <Trash2 size={13} aria-hidden="true" /> Delete
        </button> : <span />}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Cancel</button>
          <button type="button" onClick={onSave} disabled={!draft.name.trim() || !draft.styleNotes.trim()}
            className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-semibold text-stone-950 transition hover:bg-amber-300 disabled:opacity-40">
            Save narrator
          </button>
        </div>
      </div>
    </div>
  );
}

export function NarratorSection({ apiKey, imageModel, onGenerationCost }: {
  apiKey: string;
  imageModel: string;
  onGenerationCost?: Parameters<typeof generateReferencePortrait>[0]["onGenerationCost"];
}) {

  const [editing, setEditing] = useState<NarratorPersona | null>(null);
  const [generatingPortrait, setGeneratingPortrait] = useState<string | null>(null);
  const [portraitVersion, setPortraitVersion] = useState(0);
  const [error, setError] = useState("");
  const profile = usePlayerProfile();


  const narrators = allNarrators(profile);
  const canGeneratePortrait = Boolean(apiKey);

  function persist(next: PlayerProfile) {
    savePlayerProfile(next);
  }

  function selectNarrator(id: string) {
    persist({ ...profile, activeNarratorId: id, activeNarratorUpdatedAt: new Date().toISOString() });
  }

  function startCreate() {
    setEditing({
      id: `narrator-custom-${crypto.randomUUID().slice(0, 8)}`,
      name: "", tagline: "", axes: { tone: 2, detail: 2, pressure: 2, pacing: 2 },
      styleNotes: "", chatNotes: "", ttsVoice: "Charon", createdAt: new Date().toISOString(),
    });
  }

  function startEdit(persona: NarratorPersona) {
    if (persona.builtin) return;
    setEditing({ ...persona, axes: { ...persona.axes } });
  }

  function saveEditing() {
    if (!editing || !profile) return;
    const stamped = { ...editing, updatedAt: new Date().toISOString() };
    const existing = profile.customNarrators.findIndex(({ id }) => id === editing.id);
    const customNarrators = existing >= 0
      ? profile.customNarrators.map((narrator) => narrator.id === editing.id ? stamped : narrator)
      : [...profile.customNarrators, stamped];
    persist({ ...profile, customNarrators });
    setEditing(null);
  }

  function deleteEditing() {
    if (!editing || !profile) return;
    // tombstone the deletion: without it any sync partner still holding a copy would resurrect it
    const customNarrators = profile.customNarrators.filter(({ id }) => id !== editing.id);
    const switchingAway = profile.activeNarratorId === editing.id;
    persist({
      ...profile,
      customNarrators,
      activeNarratorId: switchingAway ? "narrator-chronicler" : profile.activeNarratorId,
      ...(switchingAway ? { activeNarratorUpdatedAt: new Date().toISOString() } : {}),
      deletedNarrators: { ...profile.deletedNarrators, [editing.id]: new Date().toISOString() },
    });
    setEditing(null);
  }

  async function generatePortraitFor(persona: NarratorPersona) {
    if (!apiKey || generatingPortrait) return;
    setGeneratingPortrait(persona.id);
    setError("");
    try {
      const dataUrl = await generateReferencePortrait({
        apiKey, model: imageModel, onGenerationCost,
        subject: {
          name: persona.name || "The Narrator",
          visualAnchor: portraitSubjects[persona.id] ?? `A storytelling narrator persona: ${persona.name}. ${persona.tagline}. Personality: ${persona.styleNotes.slice(0, 200)}`,
        },
      });
      await saveSceneImage(`narrator-portrait-${persona.id}`, dataUrl);
      setPortraitVersion((version) => version + 1);
    } catch (cause) {
      setError(describeTurnFailure(cause, "The portrait could not be generated. Try again in a moment."));
    } finally {
      setGeneratingPortrait(null);
    }
  }

  return (
    <section className="grid gap-2.5" aria-label="Narrator">
      <div>
        <h3 className="font-serif text-base text-stone-100">Your Narrator</h3>
        <p className="mt-0.5 text-xs leading-relaxed text-stone-500">
          The storyteller you share every campaign with. They shape how the story is told, never what is true. Swap any time; they know you, not your other worlds.
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {narrators.map((persona) => {
          const active = persona.id === profile.activeNarratorId;
          return (
            <button key={persona.id} type="button" aria-pressed={active}
              onClick={() => selectNarrator(persona.id)}
              onDoubleClick={() => startEdit(persona)}
              className={`relative flex min-w-0 items-start gap-2.5 rounded-xl border px-2.5! py-2! text-left transition hover:border-[#796043] ${active ? "border-[#9a7748] bg-[#2d251b]" : "border-[#3e362e] bg-[#211d18]"}`}>
              {active && <span className="absolute right-2 top-2 grid size-4.5 place-items-center rounded-full bg-[#e7bd78] text-[#21180f]"><Check size={11} strokeWidth={2.5} aria-hidden="true" /></span>}
              <NarratorPortrait key={`${persona.id}-${portraitVersion}`} persona={persona} size="size-14" />
              <span className="grid min-w-0 gap-0.5 pr-4">
                <span className="truncate text-sm font-semibold text-stone-100">{persona.name}</span>
                <span className="line-clamp-3 text-[11px] leading-snug text-stone-400">{persona.tagline}</span>
                <AxesSummary axes={persona.axes} />
                {!persona.builtin && <span className="mt-0.5 text-[10px] uppercase tracking-wide text-amber-200/70">Custom. Double-click to edit</span>}
              </span>
              {canGeneratePortrait && <span role="button" tabIndex={0} aria-label={`Generate portrait for ${persona.name}`}
                onClick={(event) => { event.stopPropagation(); void generatePortraitFor(persona); }}
                onKeyDown={(event) => { if (event.key === "Enter") { event.stopPropagation(); void generatePortraitFor(persona); } }}
                className="absolute bottom-1.5 right-1.5 rounded-full border border-stone-700 bg-stone-900/90 p-1 text-stone-400 transition hover:text-amber-200">
                {generatingPortrait === persona.id ? <Loader2 size={11} className="animate-spin" aria-hidden="true" /> : <Sparkles size={11} aria-hidden="true" />}
              </span>}
            </button>
          );
        })}
        <button type="button" onClick={startCreate}
          className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-stone-700 px-2.5! py-3! text-sm text-stone-400 transition hover:border-stone-500 hover:text-stone-200">
          <Plus size={15} aria-hidden="true" /> Create your own narrator
        </button>
      </div>
      {error && <p className="text-xs text-red-300">{error}</p>}
      {editing && <NarratorEditor draft={editing} onChange={setEditing} onSave={saveEditing} onCancel={() => setEditing(null)}
        onDelete={profile.customNarrators.some(({ id }) => id === editing.id) ? deleteEditing : undefined}
        onGeneratePortrait={() => void generatePortraitFor(editing)} generatingPortrait={generatingPortrait === editing.id} canGeneratePortrait={Boolean(apiKey)} />}
    </section>
  );
}
