"use client";

import { Bell, Brain, Check, ChevronDown, Coins, Cpu, Crown, Eye, EyeOff, GitBranch, Image as ImageIcon, KeyRound, Mic, Music, RefreshCw, RotateCcw, Scale, ShieldCheck, SlidersHorizontal, Sparkles, Type, UserRound, Volume2, X, type LucideIcon } from "lucide-react";
import { setTurnAlerts, turnAlertsEnabled, turnAlertsSupported } from "@/lib/turnAlert";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IMAGE_STYLE_CONTRACT, validateApiKey } from "@/lib/geminiClient";
import { isCoArenaKey } from "@/lib/coArena";
import type { AiProvider } from "@/lib/storage";
import { estimatePresetTurnCost } from "@/lib/generationCosts";
import { reconcileApiKeyDraft, resolveSavedApiKey } from "@/lib/apiKeyDraft";
import { CONFIGURATION_PRESETS, DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, MODEL_CATALOG, type ConfigurationPreset, type ModelConfig, type ThinkingPreference, type UiConfig } from "@/lib/types";
import { ModelPicker } from "./ModelPicker";
import { NarratorSection } from "./NarratorSection";

type ModelKey = keyof typeof MODEL_CATALOG;

function sameSettingsObject<T extends object>(left: T, right: T): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => left[key as keyof T] === right[key as keyof T]);
}

const thinkingOptions: readonly { value: ThinkingPreference; label: string }[] = [
  { value: "auto", label: "Auto (recommended)" },
  { value: "low", label: "Low (fastest)" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High (most deliberate)" },
];

function ThinkingSelect({ label, value, onChange }: {
  label: string;
  value: ThinkingPreference;
  onChange: (value: ThinkingPreference) => void;
}) {
  return (
    <label className="journal-card grid content-start gap-2 px-3! py-2.5! text-sm">
      <span className="flex items-center gap-2 font-semibold text-stone-100"><Brain size={15} className="accent" aria-hidden="true" /> {label}</span>
      <select className="field w-full min-w-0 px-2.5! py-2! text-sm" value={value} onChange={(event) => onChange(event.target.value as ThinkingPreference)}>
        {thinkingOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function GenerationToggle({ label, description, checked, recommended, icon: Icon, onChange }: {
  label: string;
  description: string;
  checked: boolean;
  recommended?: boolean;
  icon: LucideIcon;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <label className="journal-card grid cursor-pointer content-start gap-1.5 px-3! py-2.5! text-sm transition hover:border-stone-600">
      <span className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 font-semibold text-stone-100">
          <Icon size={15} className="accent shrink-0" aria-hidden="true" />
          <span className="min-w-0">{label}</span>
          {recommended && <span className="shrink-0 rounded-full border border-amber-300/30 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-200">Recommended</span>}
        </span>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)}
          className="toggle-switch shrink-0" aria-label={label} />
      </span>
      <span className="text-xs leading-relaxed text-stone-500">{description}</span>
    </label>
  );
}


const presetIcons: Record<ConfigurationPreset["id"], LucideIcon> = {
  cheapest: Coins,
  standard: Scale,
  quality: Crown,
};

function presetActive(preset: ConfigurationPreset, models: ModelConfig, ui: UiConfig): boolean {
  return (Object.entries(preset.models) as [keyof ConfigurationPreset["models"], string][]).every(([key, value]) => models[key] === value)
    && (Object.entries(preset.ui) as [keyof ConfigurationPreset["ui"], boolean][]).every(([key, value]) => ui[key] === value);
}

function PresetCard({ preset, active, onClick }: {
  preset: ConfigurationPreset;
  active: boolean;
  onClick: () => void;
}) {
  const Icon = presetIcons[preset.id];
  const estimate = estimatePresetTurnCost(preset.models, preset.ui);
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`relative grid min-w-0 content-start gap-1 overflow-hidden rounded-xl border px-2.5! py-2! text-left transition hover:border-[#796043] hover:bg-[#26211b] ${active ? "border-[#9a7748] bg-[#2d251b] shadow-[inset_0_1px_0_rgba(231,189,120,0.08)]" : "border-[#3e362e] bg-[#211d18]"}`}>
      {active && <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-[#e7bd78] text-[#21180f]"><Check size={12} strokeWidth={2.5} aria-hidden="true" /></span>}
      <span className="flex min-w-0 items-center gap-1.5 pr-6 font-semibold text-stone-100">
        <Icon size={15} strokeWidth={1.9} className="accent shrink-0" aria-hidden="true" />
        <span className="truncate text-sm">{preset.label}</span>
      </span>
      <span className="text-xs leading-snug">
        <span className="font-medium text-stone-300">{preset.description}</span> <span className="text-stone-500">{preset.details}</span>
      </span>
      <span className="mt-0.5 flex items-baseline justify-between gap-2 border-t border-stone-700/45 pt-1.5 text-[11px] leading-none">
        <span className="text-stone-500">Est. cost</span>
        <span className="whitespace-nowrap font-semibold tabular-nums text-amber-100/90">{estimate.label}</span>
      </span>
    </button>
  );
}

const modelGroups: {
  title: string;
  description: string;
  fields: readonly { key: ModelKey; label: string; subtitle: string; icon: LucideIcon }[];
}[] = [
  {
    title: "Core Gameplay",
    description: "Choose what drives the story, its memory, and its illustrations.",
    fields: [
      { key: "narrationModel", label: "Narration", subtitle: "Story & dialogue", icon: Sparkles },
      { key: "mechanicsModel", label: "Mechanics & Memory", subtitle: "Facts & recaps", icon: Cpu },
      { key: "dialogueModel", label: "Dialogue", subtitle: "In-conversation voices", icon: Cpu },
      { key: "decisionModel", label: "Decisions", subtitle: "Turn & scene cues", icon: GitBranch },
      { key: "imageModel", label: "Scene Images", subtitle: "Visual continuity", icon: ImageIcon },
    ],
  },
  {
    title: "Audio & Music",
    description: "Choose the models used for dictation, narration voices, and generated world music.",
    fields: [
      { key: "ttsModel", label: "Text-to-Speech", subtitle: "Read-aloud voice", icon: Volume2 },
      { key: "sttModel", label: "Speech-to-Text", subtitle: "Microphone input", icon: Mic },
      { key: "musicModel", label: "Music", subtitle: "Score & ambience", icon: Music },
    ],
  },
];

export function SettingsModal({ apiKey, coArenaKey, provider, models, ui, driveBackup, onSave, onClose }: {
  apiKey: string;
  coArenaKey: string;
  provider: AiProvider;
  models: ModelConfig;
  ui: UiConfig;
  driveBackup?: ReactNode;
  onSave: (access: { googleKey: string; coArenaKey: string; provider: AiProvider }, models: ModelConfig, ui: UiConfig) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keyInput = useRef<HTMLInputElement>(null);
  const keyTestRun = useRef(0);
  const [turnAlerts, setTurnAlertsOn] = useState(turnAlertsEnabled);
  const [turnAlertsBlocked, setTurnAlertsBlocked] = useState(false);
  const [keyDraft, setKeyDraft] = useState({ saved: apiKey, value: apiKey, edited: false });
  const [draftProvider, setDraftProvider] = useState(provider);
  const [coArenaDraft, setCoArenaDraft] = useState(coArenaKey);
  const [draft, setDraft] = useState(models);
  const [draftUi, setDraftUi] = useState(ui);
  const [error, setError] = useState("");
  const [keyVisible, setKeyVisible] = useState(false);
  const [keyCheck, setKeyCheck] = useState<"idle" | "checking" | "valid" | "failed">("idle");
  const [validatedKey, setValidatedKey] = useState<string | null>(null);

  const { value: key, edited: keyEdited } = reconcileApiKeyDraft(keyDraft, apiKey);
  const usesCoArena = draftProvider === "coarena";
  const googleKey = keyEdited ? key : apiKey;
  const visibleKey = usesCoArena ? coArenaDraft : googleKey;
  const dirty = googleKey !== apiKey || coArenaDraft !== coArenaKey || draftProvider !== provider || !sameSettingsObject(draft, models) || !sameSettingsObject(draftUi, ui);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      keyTestRun.current += 1;
      element?.close();
    };
  }, []);

  // the saved key can be replaced while the dialog is open, for example from a Drive backup
  if (keyDraft.saved !== apiKey) {
    setKeyDraft(reconcileApiKeyDraft(keyDraft, apiKey));
    setKeyCheck("idle");
    setValidatedKey(null);
  }

  // a check still running for the replaced key must not save it afterwards
  useEffect(() => () => {
    keyTestRun.current += 1;
  }, [apiKey]);

  function resetKeyCheck() {
    keyTestRun.current += 1;
    setKeyCheck("idle");
    setValidatedKey(null);
  }

  function changeKey(value: string) {
    if (usesCoArena || isCoArenaKey(value)) {
      // the first characters typed over the Google key landed in its draft
      if (!usesCoArena) setKeyDraft({ saved: apiKey, value: apiKey, edited: false });
      setDraftProvider("coarena");
      setCoArenaDraft(value);
    } else {
      setKeyDraft({ saved: apiKey, value, edited: true });
    }
    resetKeyCheck();
  }

  async function testKey(value = visibleKey.trim()): Promise<boolean> {
    if (!value || keyCheck === "checking") return false;
    const run = ++keyTestRun.current;
    setKeyCheck("checking");
    setError("");
    try {
      if (isCoArenaKey(value) !== usesCoArena) throw new Error("The key belongs to the other provider.");
      await validateApiKey({ apiKey: value, model: draft.mechanicsModel.trim() });
      if (keyTestRun.current === run) {
        setKeyCheck("valid");
        setValidatedKey(value);
      }
      return keyTestRun.current === run;
    } catch {
      if (keyTestRun.current === run) {
        setKeyCheck("failed");
        setValidatedKey(null);
      }
      return false;
    }
  }

  async function submit() {
    const next = { ...draft, narratorVoice: draft.narratorVoice.trim() || DEFAULT_MODEL_CONFIG.narratorVoice };
    for (const field of Object.keys(MODEL_CATALOG) as ModelKey[]) {
      next[field] = draft[field].trim();
      if (!next[field]) {
        setError("Enter a model ID for each role, or reset to the defaults.");
        return;
      }
    }
    const googleKeyToSave = resolveSavedApiKey(key, apiKey, keyEdited);
    const nextKey = usesCoArena ? coArenaDraft.trim() : googleKeyToSave;
    if (nextKey && validatedKey !== nextKey && !await testKey(nextKey)) return;
    const styleOverride = draftUi.imageStyleContract?.trim();
    const nextUi = {
      ...draftUi,
      storyFontScale: Math.min(125, Math.max(85, Math.round(draftUi.storyFontScale))),
      imageStyleContract: styleOverride && styleOverride !== IMAGE_STYLE_CONTRACT ? styleOverride : undefined,
    };
    try {
      onSave({ googleKey: googleKeyToSave, coArenaKey: coArenaDraft.trim(), provider: draftProvider }, next, nextUi);
      setDraftUi(nextUi);
    } catch {
      setError("Settings could not be saved in this browser.");
    }
  }

  function applyPreset(preset: ConfigurationPreset) {
    setDraft((current) => ({ ...current, ...preset.models }));
    setDraftUi((current) => ({ ...current, ...preset.ui }));
    if (draft.mechanicsModel !== preset.models.mechanicsModel) resetKeyCheck();
    setError("");
  }

  function requestClose() {
    if (!dirty) {
      onClose();
      return;
    }
    setConfirmDiscard(true);
  }

  return (
    <dialog ref={dialog} onCancel={(event) => {
      event.preventDefault();
      requestClose();
    }} aria-labelledby="settings-title"
      className="modal w-[calc(100%-1.5rem)]! max-w-2xl xl:max-w-4xl overflow-visible!">
      <div className="flex max-h-[calc(100dvh-1.75rem)] flex-col overflow-hidden rounded-xl">
        <header className="flex shrink-0 items-start gap-3 border-b border-stone-800 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
          <div className="brand-mark shrink-0">
            <SlidersHorizontal size={19} strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="eyebrow">LiteDnD · Preferences</p>
            <h2 id="settings-title" className="mt-1 font-serif text-3xl leading-none">Settings</h2>
            <p className="mt-2 text-sm text-stone-400">Choose how the world sounds, looks, and tells its story.</p>
          </div>
          <button type="button" onClick={requestClose} className="icon-button" aria-label="Close settings"><X size={17} aria-hidden="true" /></button>
        </header>

        <div data-settings-scroll className="min-h-0 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          <section className="journal-card">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="settings-api-key" className="flex items-center gap-2 text-sm font-semibold">
                <KeyRound size={15} strokeWidth={1.8} className="accent" aria-hidden="true" /> API Key
              </label>
              {!usesCoArena && <span className="rounded-full border border-stone-700 px-2 py-0.5 text-xs text-stone-400">Optional Drive sync</span>}
            </div>
            <div role="group" aria-label="AI provider" className="mb-2 grid grid-cols-2 gap-2">
              {([["google", "Google"], ["coarena", "CoArena"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={draftProvider === id}
                className="button justify-center! aria-pressed:border-amber-400/50! aria-pressed:text-amber-200!"
                onClick={() => { setDraftProvider(id); resetKeyCheck(); }}>{label}</button>)}
            </div>
            <div className="relative">
              <input ref={keyInput} id="settings-api-key" className="field w-full min-w-0 pr-11 text-sm" type={keyVisible ? "text" : "password"}
                value={visibleKey} onChange={(event) => changeKey(event.target.value)} placeholder={usesCoArena ? "Paste your CoArena API key" : "Paste your Google AI Studio API key"} autoComplete="off" spellCheck={false}
                onPaste={() => window.setTimeout(() => void testKey(keyInput.current?.value.trim() ?? visibleKey.trim()), 0)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void submit();
                  }
                }} />
              <button type="button" className="icon-button absolute right-1.5 top-1/2 size-8 -translate-y-1/2" aria-label={keyVisible ? "Hide API key" : "Reveal API key"}
                onClick={() => setKeyVisible((visible) => !visible)}>
                {keyVisible ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" aria-live="polite">
              <button type="button" className="subtle-button inline-flex items-center gap-1 px-1.5 py-0.5" disabled={!visibleKey.trim() || keyCheck === "checking"} onClick={() => void testKey()}>
                <ShieldCheck size={12} aria-hidden="true" /> {keyCheck === "checking" ? "Testing key…" : "Test key"}
              </button>
              {keyCheck === "valid" && <span className="text-emerald-300">Key verified</span>}
              {keyCheck === "failed" && <>
                <span role="alert" className="text-rose-300">{usesCoArena ? "CoArena could not verify this key. It may be wrong, out of free usage for today, or CoArena may be down." : "Google AI could not verify this key."}</span>
                <button type="button" className="subtle-button inline-flex items-center gap-1 px-1.5 py-0.5 text-amber-200" onClick={() => void testKey()}>
                  <RefreshCw size={12} aria-hidden="true" /> Retry
                </button>
              </>}
            </div>
            {usesCoArena ? <p className="mt-2 text-xs leading-relaxed text-stone-400">
              Get a key in <a className="accent underline underline-offset-4" href="https://coarena.ai/account/api" target="_blank" rel="noreferrer">CoArena</a>.
              {" "}Your browser sends it directly to CoArena. The story, conversations and dice work, on models that may differ from the ones chosen below. Art, voice and music stay off until you switch back to Google.
              <span className="mt-2 block text-amber-200">CoArena keeps everything you send and may license it to others. You cannot take it back, so leave out anything private.</span>
            </p> : <p className="mt-2 text-xs leading-relaxed text-stone-400">
              Get a key in <a className="accent underline underline-offset-4" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Google AI Studio</a>.
              {" "}Your browser sends it directly to Google. Higher-quality image and music models may require a paid-tier key.
            </p>}
          </section>

          <section aria-label="Configuration presets" className="border-t border-stone-800 pt-4">
            <h3 className="font-serif text-xl leading-tight">Configuration presets</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">Apply a starting point, then fine-tune below. Voice and text size are preserved; changing any control creates a custom mix.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {CONFIGURATION_PRESETS.map((preset) => <PresetCard key={preset.id} preset={preset} active={presetActive(preset, draft, draftUi)} onClick={() => applyPreset(preset)} />)}
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-stone-500">Estimates use a medium-context turn at paid-tier list prices; free-tier quota may cost less. Upper ranges include automatic scene art or speech when triggered; occasional portraits and music are additional. Actual measured usage appears in GM Tools → Costs.</p>
          </section>

          {driveBackup}

          <div className="border-t border-stone-800 pt-4">
            <NarratorSection apiKey={resolveSavedApiKey(key, apiKey, keyEdited) ?? ""} imageModel={draft.imageModel} />
          </div>

          <section aria-label="Interface" className="border-t border-stone-800 pt-4">
            <h3 className="font-serif text-xl leading-tight">Interface</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">Adjust the reading size used inside the story.</p>
            <label className="journal-card grid content-start gap-2.5 px-3! py-2.5! text-sm">
              <span className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold text-stone-100"><Type size={15} className="accent" aria-hidden="true" /> Story text size</span>
                <span className="rounded-full border border-stone-700 px-2 py-0.5 text-xs tabular-nums text-stone-400" aria-live="polite">{draftUi.storyFontScale}%</span>
              </span>
              <input type="range" min={85} max={125} step={5} value={draftUi.storyFontScale} aria-label="Story text size"
                className="playback-range w-full"
                style={{ "--progress": `${((draftUi.storyFontScale - 85) / 40) * 100}%` } as CSSProperties}
                onChange={(event) => setDraftUi((current) => ({ ...current, storyFontScale: Number(event.target.value) }))} />
              <span className="flex justify-between text-[11px] text-stone-500" aria-hidden="true"><span>Compact</span><span>Comfortable</span><span>Large</span></span>
            </label>
            <p className="mt-2 text-[11px] leading-relaxed text-stone-500">Narration voice now follows your narrator. Pick or edit voices in the Narrator section above.</p>
          </section>

          <section aria-label="Automatic generation" className="border-t border-stone-800 pt-4">
            <h3 className="font-serif text-xl leading-tight">Automatic generation</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">Control paid media generation during story turns. Manual generation buttons remain available when a toggle is off.</p>
            <div className="grid gap-2">
              <GenerationToggle label="Character portraits" description="Generate reference portraits for the player and appearing characters so scenes preserve faces and wardrobe." icon={UserRound}
                checked={draftUi.autoCharacterPortraits} recommended
                onChange={(enabled) => setDraftUi((current) => ({ ...current, autoCharacterPortraits: enabled }))} />
              <GenerationToggle label="Scene artwork" description="Paint scene transitions automatically using available character references and prior campaign art." icon={ImageIcon}
                checked={draftUi.autoSceneImages}
                onChange={(enabled) => setDraftUi((current) => ({ ...current, autoSceneImages: enabled }))} />
              <GenerationToggle label="Narration voice" description="Generate spoken narration after each game-master turn." icon={Volume2}
                checked={draftUi.autoNarrationSpeech}
                onChange={(enabled) => setDraftUi((current) => ({ ...current, autoNarrationSpeech: enabled }))} />
            </div>
          </section>

          {turnAlertsSupported() && <section aria-label="Alerts" className="border-t border-stone-800 pt-4">
            <h3 className="mb-3 font-serif text-xl leading-tight">Alerts</h3>
            <GenerationToggle label="Tell me when it’s my turn" description="Show a notification on this device when the story is ready and LiteDnD is in the background." icon={Bell}
              checked={turnAlerts} onChange={(enabled) => {
                setTurnAlertsBlocked(false);
                void setTurnAlerts(enabled).then((on) => {
                  setTurnAlertsOn(on);
                  setTurnAlertsBlocked(enabled && !on);
                });
              }} />
            {turnAlertsBlocked && <p role="status" className="mt-2 text-xs text-amber-200">Your browser is blocking notifications. Allow them for this site, then try again.</p>}
          </section>}

          <section aria-label="Image style" className="border-t border-stone-800 pt-4">
            <h3 className="font-serif text-xl leading-tight">Image style</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">The style contract prepended to every generated image, portraits and scenes alike. Edit it to make the game yours; keep it as one consistent look so scenes and portraits stay in the same hand.</p>
            <textarea value={draftUi.imageStyleContract ?? IMAGE_STYLE_CONTRACT} rows={5} maxLength={4000} aria-label="Image style contract"
              className="field block w-full min-w-0 resize-y px-2.5! py-2! text-xs leading-relaxed"
              onChange={(event) => setDraftUi((current) => ({ ...current, imageStyleContract: event.target.value }))} />
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-[11px] leading-relaxed text-stone-500">Saving text identical to the default keeps the built-in contract, so future improvements still reach you.</p>
              {(draftUi.imageStyleContract ?? IMAGE_STYLE_CONTRACT).trim() !== IMAGE_STYLE_CONTRACT && <button type="button"
                className="shrink-0 rounded-full border border-stone-700 px-3 py-1 text-xs font-medium text-stone-300 transition hover:border-stone-500 hover:text-stone-100"
                onClick={() => setDraftUi((current) => ({ ...current, imageStyleContract: undefined }))}>
                Reset to default
              </button>}
            </div>
          </section>

          <section aria-label="Dice checks" className="border-t border-stone-800 pt-4">
            <h3 className="font-serif text-xl leading-tight">Dice checks</h3>
            <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">Choose how the confirmation dialog behaves when your action requires a dice check.</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
              <label className="space-y-1 text-sm font-medium text-stone-300">
                <span className="block">Confirmation</span>
                <select className="field block w-full min-w-0 px-2.5! py-2! text-sm" value={draftUi.diceConfirmMode}
                  onChange={(event) => setDraftUi((current) => ({ ...current, diceConfirmMode: event.target.value as typeof current.diceConfirmMode }))}>
                  <option value="auto">Roll immediately</option>
                  <option value="wait">Wait for me</option>
                  <option value="countdown">Countdown, then roll</option>
                </select>
              </label>
              {draftUi.diceConfirmMode === "countdown" && <label className="space-y-1 text-sm font-medium text-stone-300">
                <span className="block">Seconds</span>
                <select className="field block w-full min-w-0 px-2.5! py-2! text-sm" value={draftUi.diceConfirmSeconds}
                  onChange={(event) => setDraftUi((current) => ({ ...current, diceConfirmSeconds: Number(event.target.value) }))}>
                  <option value={3}>3</option>
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                </select>
              </label>}
            </div>
          </section>

          <details className="group border-t border-stone-800 pt-4">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3 font-serif text-xl leading-tight text-stone-100 marker:hidden [&::-webkit-details-marker]:hidden">
              <span>Advanced model controls
                <span className="mt-1 block text-xs font-normal leading-relaxed text-stone-400">Only change these when the presets are not enough. Model and thinking overrides can increase cost and latency.</span>
              </span>
              <ChevronDown size={18} aria-hidden="true" className="mt-1 shrink-0 transition group-open:rotate-180" />
            </summary>
            <div className="mt-4 space-y-5">
          {modelGroups.map(({ title, description, fields }) => (
            <section key={title} aria-label={title} className="border-t border-stone-800 pt-4">
              <h3 className="font-serif text-xl leading-tight">{title}</h3>
              <p className="mb-3 mt-1 text-xs leading-relaxed text-stone-400">{description}</p>
              <div className="grid gap-2">
                {fields.map(({ key: field, label, subtitle, icon }) => (
                  <ModelPicker key={field} label={label} subtitle={subtitle} icon={icon}
                    value={draft[field]} options={MODEL_CATALOG[field]}
                    onChange={(value) => {
                      setDraft((current) => ({ ...current, [field]: value }));
                      if (field === "mechanicsModel") resetKeyCheck();
                      setError("");
                    }} />
                ))}
                {title === "Core Gameplay" && <>
                  <div className="mt-1 grid gap-2 sm:grid-cols-2">
                    <ThinkingSelect label="Narration thinking" value={draft.narrationThinking}
                      onChange={(value) => setDraft((current) => ({ ...current, narrationThinking: value }))} />
                    <ThinkingSelect label="Mechanics thinking" value={draft.mechanicsThinking}
                      onChange={(value) => setDraft((current) => ({ ...current, mechanicsThinking: value }))} />
                  </div>
                  <p className="text-xs leading-relaxed text-stone-500">
                    Auto uses the measured level for each task: low for story turns, minimal for ledger updates, and higher only where search, compression, or a manual task benefits. Manual levels override that behavior and can increase cost and latency.
                  </p>
                </>}
              </div>
            </section>
          ))}
            </div>
          </details>
        </div>

        <footer className="shrink-0 space-y-3 border-t border-stone-800 bg-[#191715] px-4 py-3 sm:px-6">
          {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
          {confirmDiscard && dirty ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/30 bg-amber-950/20 px-3 py-2 text-sm text-amber-100">
            <span>Discard unsaved settings changes?</span>
            <span className="flex gap-2">
              <button type="button" className="button px-3 py-1.5 text-rose-200" onClick={onClose}>Discard</button>
              <button type="button" className="button px-3 py-1.5" onClick={() => setConfirmDiscard(false)}>Keep editing</button>
            </span>
          </div> : dirty ? <p className="text-xs text-amber-200/90" role="status">Unsaved changes</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" className="button" onClick={() => {
              setDraft({ ...DEFAULT_MODEL_CONFIG });
              setDraftUi({ ...DEFAULT_UI_CONFIG });
              if (draft.mechanicsModel !== DEFAULT_MODEL_CONFIG.mechanicsModel) resetKeyCheck();
              setError("");
            }}><RotateCcw size={14} aria-hidden="true" /> Reset defaults</button>
            <button type="button" className="button button-primary px-4!" disabled={keyCheck === "checking"} onClick={() => void submit()}>{keyCheck === "checking" ? "Testing key…" : "Save settings"}</button>
          </div>
        </footer>
      </div>
    </dialog>
  );
}
