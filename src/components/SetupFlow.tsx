"use client";

import { ArrowLeft, ArrowRight, Feather } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { ImportSaveButton } from "./ImportSaveButton";
import { SetupAssistantChat, type SetupSnapshot } from "./SetupAssistantChat";
import { SetupPromptTools } from "./SetupPromptTools";
import { SetupPortrait } from "./SetupPortrait";
import { MeasurementInput } from "./MeasurementInput";
import { InfoTip } from "./InfoTip";
import type {
  CharacterSuggestion,
  CharacterWorldFitAssessment,
  SetupAssistantChatMessage,
  SetupAssistantProgress,
  SetupAssistantResult,
  SetupPromptKind,
} from "@/lib/geminiClient";
import { canonicalMeasurementKey, canonicalNumericMeasurementKey, formatMeasurement, normalizeMeasurementValue, parseMeasurement, type MeasurementKind, type MeasurementSystem } from "@/lib/measurements";
import { CHARACTER_GENDERS, type CharacterSetupProperties, type WorldBrief, type WorldBriefEntity } from "@/lib/types";
import { type CharacterSheetProposal, type GameDifficulty } from "@/lib/dice";
import { DifficultyStep } from "./DifficultyStep";
import { WorldBriefStep } from "./WorldBriefStep";
import { renderWorldBrief } from "@/lib/geminiClient";
import { SheetStep } from "./SheetStep";
import { openSetupDraftWriter, type SetupChats, type SetupDraft, type SetupDraftText, type SetupGenderSource, type SetupInputs } from "@/lib/setupDraft";

const characterFields = [
  ["name", "Name", "Ari Vance"],
  ["gender", "Gender", ""],
  ["age", "Age", "28"],
  ["height", "Height", "5'10\" / 178 cm"],
  ["weight", "Weight", "160 lb / 73 kg"],
] as const;

function normalizeAssistantProperties(properties: CharacterSetupProperties, systems: Record<MeasurementKind, MeasurementSystem>): CharacterSetupProperties {
  const normalized = { ...properties };
  for (const kind of ["height", "weight"] as const) {
    const value = normalized[kind];
    if (value?.trim()) normalized[kind] = normalizeMeasurementValue(kind, value, systems[kind]);
  }
  return normalized;
}

type MeasurementCanonicals = Record<MeasurementKind, number | undefined>;

function sheetInputKeyFor(worldPrompt: string, characterPrompt: string, properties: Record<string, string | undefined>): string {
  // trim line edges and collapse horizontal runs, but keep line structure: indentation/list nesting is meaningful in drafts
  const clean = (value: string) => value.split("\n").map((line) => line.replace(/[ \t]+/g, " ").trimEnd()).join("\n").trim();
  return JSON.stringify([clean(worldPrompt), clean(characterPrompt), Object.keys(properties).sort().map((key) => [key, clean(properties[key] ?? "")])]);
}

export function SetupFlow({ initialDraft, hasKey, locked, onSettings, onBegin, onDeriveSheet, onImport, onAssistant, onGeneratePortrait, onTweakPortrait, onGenerateWorldBrief, onReviseWorldBrief, onPaintBriefEntity, autoPaintBriefCast, onCharacterSuggestions, onAssessWorldFit }: {
  initialDraft?: SetupDraft;
  hasKey: boolean;
  locked: boolean;
  onSettings: () => void;
  onBegin: (worldPrompt: string, characterPrompt: string, properties: CharacterSetupProperties, portrait: string | undefined, worldFitNote: string | undefined, setup: { difficulty: GameDifficulty; sheet?: CharacterSheetProposal; worldCast?: { name: string; summary: string; portrait?: string }[]; systemPressures?: import("@/lib/types").SystemPressure[] }) => Promise<void>;
  onDeriveSheet: (input: {
    worldPrompt: string;
    characterPrompt: string;
    properties: CharacterSetupProperties;
    difficulty: GameDifficulty;
    currentSheet?: unknown;
    tweakRequest?: string;
  }) => Promise<CharacterSheetProposal & { adjustments: string[] }>;
  onGeneratePortrait: (worldPrompt: string, characterPrompt: string, physicalProperties: CharacterSetupProperties) => Promise<string>;
  onTweakPortrait: (worldPrompt: string, characterPrompt: string, physicalProperties: CharacterSetupProperties, portrait: string, instruction: string) => Promise<string>;
  onImport: (file: File) => Promise<void>;
  onAssistant: (kind: SetupPromptKind, input: {
    instruction: string;
    history: SetupAssistantChatMessage[];
    draft: string;
    world?: string;
    characterProperties?: CharacterSetupProperties;
    onProgress?: (progress: SetupAssistantProgress) => void;
  }) => Promise<SetupAssistantResult>;
  onGenerateWorldBrief: (worldPrompt: string) => Promise<WorldBrief>;
  onReviseWorldBrief: (input: { brief: WorldBrief; instruction: string; worldPrompt: string; previousInstructions: string[] }) => Promise<{ brief: WorldBrief; reply: string }>;
  onPaintBriefEntity: (input: { name: string; summary: string; worldPrompt: string }) => Promise<string>;
  autoPaintBriefCast: boolean;
  onCharacterSuggestions: (world: string, previousLabels?: string[]) => Promise<CharacterSuggestion[]>;
  onAssessWorldFit: (world: string, properties: CharacterSetupProperties) => Promise<CharacterWorldFitAssessment>;
}) {
  const saved = initialDraft?.text;
  const savedArt = initialDraft?.art;
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(saved?.step ?? 1);
  const [difficulty, setDifficulty] = useState<GameDifficulty>(saved?.difficulty ?? "normal");
  const [sheet, setSheet] = useState<(CharacterSheetProposal & { adjustments: string[] }) | undefined>(saved?.sheet);
  const [sheetDifficulty, setSheetDifficulty] = useState<GameDifficulty | undefined>(saved?.sheetDifficulty);
  const [sheetDeriving, setSheetDeriving] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [sheetInputKey, setSheetInputKey] = useState(saved?.sheetInputKey ?? "");
  const [world, setWorld] = useState(saved?.world ?? "");
  const [briefState, setBriefState] = useState<{ brief: WorldBrief; seed: string } | undefined>(saved?.briefState);
  const worldBrief = briefState?.brief;
  const [detailsStatus, setDetailsStatus] = useState<"idle" | "loading" | "ready" | "failed">(saved?.briefState ? "ready" : "idle");
  const [briefReplies, setBriefReplies] = useState<{ instruction: string; reply: string }[]>(saved?.briefReplies ?? []);
  const [briefIterating, setBriefIterating] = useState(false);
  const [briefIterationError, setBriefIterationError] = useState("");
  const [briefPortraits, setBriefPortraits] = useState<Record<string, string>>(savedArt?.briefPortraits ?? {});
  const [briefPortraitBusy, setBriefPortraitBusy] = useState<Record<string, boolean>>({});
  const [playingAs, setPlayingAsState] = useState<string | undefined>(saved?.playingAs);
  const playingAsRef = useRef<string | undefined>(saved?.playingAs);
  const setPlayingAs = (next: string | undefined) => { playingAsRef.current = next; setPlayingAsState(next); };
  const playingAsSeed = useRef(saved?.playingAsSeed ?? "");
  const customDraftStash = useRef(saved?.customDraft ?? "");
  const customGenderStash = useRef(saved?.customGender ?? "");
  const lastAdopted = useRef<{ name: string; portrait?: string } | undefined>(savedArt?.lastAdopted);
  const briefPainted = useRef(new Set<string>(Object.keys(savedArt?.briefPortraits ?? {})));
  const detailsSeed = useRef("");
  const [character, setCharacter] = useState(saved?.character ?? "");
  const [properties, setProperties] = useState<CharacterSetupProperties>(saved?.properties ?? {});
  const [genderSource, setGenderSourceState] = useState<SetupGenderSource | undefined>(
    saved?.genderSource ?? (saved?.properties.gender ? "player" : undefined),
  );
  const genderSourceRef = useRef<SetupGenderSource | undefined>(genderSource);
  const genderSourceWasRecorded = useRef(saved?.genderSource !== undefined);
  const customGenderSourceStash = useRef<SetupGenderSource | undefined>(
    saved?.customGenderSource ?? (saved?.customGender ? "assistant" : undefined),
  );
  function setGenderSource(source: SetupGenderSource | undefined) {
    genderSourceRef.current = source;
    setGenderSourceState(source);
    genderSourceWasRecorded.current = true;
  }
  const [measurementSystems, setMeasurementSystems] = useState<Record<MeasurementKind, MeasurementSystem>>(saved?.measurementSystems ?? { height: "metric", weight: "metric" });
  const [portrait, setPortrait] = useState<string | undefined>(savedArt?.portrait);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [portraitBusy, setPortraitBusy] = useState(false);
  const [checkingFit, setCheckingFit] = useState(false);
  const [advanceChecking, setAdvanceChecking] = useState(false);
  const [fitCheck, setFitCheck] = useState<{ key: string; assessment: CharacterWorldFitAssessment | null } | undefined>(saved?.fitCheck);
  const [suggestions, setSuggestions] = useState<{
    world: string;
    status: "loading" | "ready" | "failed";
    pills?: CharacterSuggestion[];
  }>();
  const assessWorldFitRef = useRef(onAssessWorldFit);
  const fitRequest = useRef(0);
  const fitKeyRef = useRef("");
  const fitInflight = useRef<{ key: string; promise: Promise<CharacterWorldFitAssessment | undefined> } | undefined>(undefined);
  const autoFitKeys = useRef(new Set<string>());
  const [measurementCanonicals, setMeasurementCanonicals] = useState<MeasurementCanonicals>(saved?.measurementCanonicals ?? { height: undefined, weight: undefined });
  const [chats, setChats] = useState<SetupChats>(saved?.chats ?? { world: [], character: [] });
  const [assistantInputs, setAssistantInputs] = useState<SetupInputs>(saved?.inputs ?? { world: "", character: "" });
  const [briefInstruction, setBriefInstruction] = useState(saved?.briefInstruction ?? "");
  const [sheetInstruction, setSheetInstruction] = useState(saved?.sheetInstruction ?? "");
  const [draftWriter] = useState(openSetupDraftWriter);
  const unsavedDraft = useRef<SetupDraftText | undefined>(undefined);

  const [unsavedParts, setUnsavedParts] = useState({ text: false, art: false });
  const trackDraftSave = useCallback((part: "text" | "art", saving: Promise<void>) => {
    void saving.then(
      () => setUnsavedParts((current) => current[part] ? { ...current, [part]: false } : current),
      (error) => {
        console.error(part === "text" ? "Story setup could not be saved" : "Story setup portraits could not be saved", error);
        setUnsavedParts((current) => ({ ...current, [part]: true }));
      },
    );
  }, []);

  const flushDraft = useCallback(() => {
    const text = unsavedDraft.current;
    if (!text) return;
    unsavedDraft.current = undefined;
    trackDraftSave("text", draftWriter.saveText(text));
  }, [draftWriter, trackDraftSave]);

  useEffect(() => {
    unsavedDraft.current = {
      version: 1, step, difficulty, sheet, sheetDifficulty, sheetInputKey, world, briefState, briefReplies,
      playingAs, playingAsSeed: playingAsSeed.current, customDraft: customDraftStash.current, customGender: customGenderStash.current,
      customGenderSource: customGenderSourceStash.current, character, properties, genderSource,
      measurementSystems, measurementCanonicals, fitCheck, chats, inputs: assistantInputs, briefInstruction, sheetInstruction,
    };
    const timeout = window.setTimeout(flushDraft, 400);
    return () => window.clearTimeout(timeout);
  }, [flushDraft, step, difficulty, sheet, sheetDifficulty, sheetInputKey, world, briefState, briefReplies, playingAs,
    character, properties, genderSource, measurementSystems, measurementCanonicals, fitCheck, chats, assistantInputs, briefInstruction, sheetInstruction]);

  useEffect(() => {
    trackDraftSave("art", draftWriter.saveArt({ briefPortraits, portrait, lastAdopted: lastAdopted.current }));
  }, [draftWriter, trackDraftSave, briefPortraits, portrait, playingAs]);

  useEffect(() => {
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") flushDraft();
    };
    document.addEventListener("visibilitychange", saveWhenHidden);
    window.addEventListener("pagehide", flushDraft);
    return () => {
      document.removeEventListener("visibilitychange", saveWhenHidden);
      window.removeEventListener("pagehide", flushDraft);
      flushDraft();
    };
  }, [flushDraft]);

  const isWorld = step === 1;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);
  const isDetails = step === 2;
  const isCharacter = step === 3;
  const kind: SetupPromptKind = isCharacter ? "character" : "world";
  const draft = isWorld ? world : character;
  const setDraft = isWorld ? setWorld : setCharacter;
  const profile: CharacterSetupProperties = {};
  const details = characterFields.flatMap(([key, label]) => {
    const value = properties[key]?.trim();
    if (!value) return [];
    profile[key] = value;
    return [label + ": " + value];
  }).join("\n");
  const characterPrompt = [details, character.trim()].filter(Boolean).join("\n\n");
  const worldPrompt = world.trim();
  const briefIsCurrent = Boolean(briefState) && briefState?.seed === worldPrompt;
  const detailsText = briefIsCurrent && worldBrief ? renderWorldBrief(worldBrief) : "";
  const fullWorldPrompt = [worldPrompt, detailsText].filter(Boolean).join("\n\n");
  const briefIsStale = Boolean(worldBrief) && !briefIsCurrent;
  const physicalProperties: CharacterSetupProperties = {};
  for (const key of ["age", "gender", "height", "weight"] as const) {
    const value = properties[key]?.trim();
    if (value) physicalProperties[key] = value;
  }
  const fitProperties = { ...physicalProperties };
  for (const key of ["height", "weight"] as const) {
    const value = physicalProperties[key];
    if (!value) continue;
    const canonical = measurementCanonicals[key];
    fitProperties[key] = canonical === undefined
      ? canonicalMeasurementKey(key, value, measurementSystems[key])
      : canonicalNumericMeasurementKey(key, canonical);
  }
  const fitKey = JSON.stringify({ world: fullWorldPrompt, properties: fitProperties });
  const matchedFit = fitCheck?.key === fitKey ? fitCheck : undefined;
  const fitWarning = matchedFit?.assessment?.hasConcerns ? matchedFit.assessment : undefined;
  const fitCheckFailed = Boolean(matchedFit && !matchedFit.assessment);
  const currentSuggestions = suggestions?.world === fullWorldPrompt && hasKey ? suggestions : undefined;
  const busy = locked || assistantBusy || portraitBusy || advanceChecking;
  const actionBusy = busy || checkingFit;
  const missingRequiredGender = isCharacter && !properties.gender;
  const canAdvance = isDetails
    ? detailsStatus !== "loading" && !briefIterating
    : Boolean(isWorld ? worldPrompt : characterPrompt) && !missingRequiredGender;

  useEffect(() => {
    assessWorldFitRef.current = onAssessWorldFit;
  });
  // a revised or regenerated brief can rename, rewrite, or remove the selected starting
  // character. reseed the adoption when they still exist; drop back to custom creation when
  // they are gone — a stale preset must never survive into the sheet or story
  useEffect(() => {
    if (!playingAs || !worldBrief) return;
    const entity = worldBrief.startingCharacters.find((candidate) => candidate.name === playingAs);
    if (!entity) {
      // same undo as choosing custom creation: the stashed custom draft, name, and gender
      // return exactly as the player left them rather than vanishing with the preset
      if (lastAdopted.current) {
        const adopted = lastAdopted.current;
        const stashedGender = customGenderStash.current;
        const stashedGenderSource = customGenderSourceStash.current;
        setProperties((current) => {
          if (current.name !== adopted.name) return current;
          customGenderStash.current = "";
          customGenderSourceStash.current = undefined;
          return { ...current, name: "", ...(stashedGender ? { gender: stashedGender } : {}) };
        });
        if (stashedGender) setGenderSource(stashedGenderSource ?? "assistant");
        if (adopted.portrait) setPortrait((current) => current === adopted.portrait ? undefined : current);
      }
      const stashedDraft = customDraftStash.current;
      customDraftStash.current = "";
      setCharacter(stashedDraft);
      setPlayingAs(undefined);
      playingAsSeed.current = "";
      lastAdopted.current = undefined;
      return;
    }
    if (entity.summary !== playingAsSeed.current) {
      playingAsSeed.current = entity.summary;
      setCharacter(entity.summary);
    }
  }, [worldBrief, playingAs]);


  useEffect(() => {
    fitKeyRef.current = fitKey;
  }, [fitKey]);

  const runFitCheck = useCallback((key: string, worldForCheck: string, physicalForCheck: CharacterSetupProperties) => {
    if (fitInflight.current?.key === key) return fitInflight.current.promise;
    const request = ++fitRequest.current;
    setCheckingFit(true);
    const promise = (async (): Promise<CharacterWorldFitAssessment | undefined> => {
      try {
        const assessment = await assessWorldFitRef.current(worldForCheck, physicalForCheck);
        if (fitRequest.current !== request || fitKeyRef.current !== key) return undefined;
        setFitCheck({ key, assessment });
        return assessment;
      } catch {
        if (fitRequest.current === request && fitKeyRef.current === key) setFitCheck({ key, assessment: null });
        return undefined;
      } finally {
        if (fitRequest.current === request) setCheckingFit(false);
      }
    })();
    fitInflight.current = { key, promise };
    void promise.finally(() => {
      if (fitInflight.current?.promise === promise) fitInflight.current = undefined;
    });
    return promise;
  }, []);

  useEffect(() => {
    if (!isCharacter || !hasKey || !fullWorldPrompt) return;
    const physicalForCheck: CharacterSetupProperties = {};
    for (const key of ["age", "gender", "height", "weight"] as const) {
      const value = properties[key]?.trim();
      if (value) physicalForCheck[key] = value;
    }
    if (!Object.keys(physicalForCheck).length || !properties.gender || autoFitKeys.current.has(fitKey) || fitCheck?.key === fitKey) return;
    const key = fitKey;
    const worldForCheck = fullWorldPrompt;
    const timeout = window.setTimeout(() => {
      autoFitKeys.current.add(key);
      void runFitCheck(key, worldForCheck, physicalForCheck);
    }, 1800);
    return () => window.clearTimeout(timeout);
  }, [fitCheck?.key, fitKey, hasKey, isCharacter, properties, runFitCheck, fullWorldPrompt]);

  async function loadSuggestions(refresh = false) {
    if (!hasKey || !fullWorldPrompt || currentSuggestions?.status === "loading" || (!refresh && currentSuggestions?.status === "ready")) return;
    const previous = currentSuggestions?.pills;
    const pending = { world: fullWorldPrompt, status: "loading" as const, pills: previous };
    setSuggestions(pending);
    try {
      const pills = await onCharacterSuggestions(fullWorldPrompt, previous?.map(({ label }) => label));
      setSuggestions((current) => current === pending ? { world: fullWorldPrompt, status: "ready", pills } : current);
    } catch {
      setSuggestions((current) => current === pending ? { world: fullWorldPrompt, status: "failed" } : current);
    }
  }

  function adoptCastCharacter(entity: WorldBriefEntity) {
    const seedText = entity.summary;
    setPlayingAs(entity.name);
    setProperties((current) => {
      // the custom profile's gender is stashed with its draft — the preset's gender choice
      // must never overwrite what the player picked for their own character
      if (current.gender) {
        customGenderStash.current = current.gender;
        customGenderSourceStash.current = genderSourceWasRecorded.current ? genderSourceRef.current ?? "assistant" : "assistant";
      }
      return { ...current, name: entity.name };
    });
    setCharacter((current) => {
      // the preset's concept IS the character now — a hidden custom draft must never drive the
      // sheet or story for a pre-made character. custom writing is stashed, not destroyed:
      // switching back to creation restores it exactly as typed
      if (current.trim() && current !== playingAsSeed.current) customDraftStash.current = current;
      playingAsSeed.current = seedText;
      return seedText;
    });
    const painted = briefPortraits[entity.name];
    const previousAdoptPortrait = lastAdopted.current?.portrait;
    lastAdopted.current = { name: entity.name, ...(painted ? { portrait: painted } : {}) };
    setPortrait((current) => {
      if (painted) return painted;
      // switching to an unpainted character must not keep the previous adoptee's face,
      // but a portrait the player generated or uploaded themselves is theirs
      return current && current === previousAdoptPortrait ? undefined : current;
    });
  }

  function chooseCustomCharacter() {
    // undo whatever the adoption planted, but only where the player left it untouched
    if (lastAdopted.current) {
      const adopted = lastAdopted.current;
      const restoringCustom = properties.name === adopted.name;
      const stashedGender = customGenderStash.current;
      const stashedGenderSource = customGenderSourceStash.current;
      setProperties((current) => {
        if (current.name !== adopted.name) return current;
        customGenderStash.current = "";
        customGenderSourceStash.current = undefined;
        return { ...current, name: "", ...(stashedGender ? { gender: stashedGender } : {}) };
      });
      if (restoringCustom && stashedGender) setGenderSource(stashedGenderSource ?? "assistant");
      if (adopted.portrait) setPortrait((current) => current === adopted.portrait ? undefined : current);
    }
    const seed = playingAsSeed.current;
    setCharacter((current) => {
      if (current !== seed) return current;
      const stashed = customDraftStash.current;
      customDraftStash.current = "";
      return stashed;
    });
    setPlayingAs(undefined);
    playingAsSeed.current = "";
    lastAdopted.current = undefined;
  }

  function paintBriefEntity(entity: WorldBriefEntity, worldContext?: string) {
    if (!hasKey || briefPainted.current.has(entity.name)) return;
    briefPainted.current.add(entity.name);
    setBriefPortraitBusy((current) => ({ ...current, [entity.name]: true }));
    void onPaintBriefEntity({ name: entity.name, summary: entity.summary, worldPrompt: worldContext ?? fullWorldPrompt })
      .then((image) => {
        setBriefPortraits((current) => ({ ...current, [entity.name]: image }));
        if (playingAsRef.current === entity.name) {
          setPortrait((current) => {
            const planted = lastAdopted.current?.portrait;
            if (current && current !== planted) return current;
            lastAdopted.current = { name: entity.name, portrait: image };
            return image;
          });
        }
      })
      .catch(() => { briefPainted.current.delete(entity.name); })
      .finally(() => setBriefPortraitBusy((current) => ({ ...current, [entity.name]: false })));
  }

  function autoPaintCast(brief: WorldBrief) {
    if (!autoPaintBriefCast) return;
    for (const entity of brief.startingCharacters) paintBriefEntity(entity);
  }

  async function generateBrief() {
    if (!hasKey || !worldPrompt) return;
    const seed = worldPrompt;
    detailsSeed.current = seed;
    setDetailsStatus("loading");
    try {
      const brief = await onGenerateWorldBrief(seed);
      if (detailsSeed.current !== seed) {
        setDetailsStatus((current) => current === "loading" ? "idle" : current);
        return;
      }
      setBriefState({ brief, seed });
      setBriefReplies([]);
      setBriefIterationError("");
      setDetailsStatus("ready");
      autoPaintCast(brief);
    } catch {
      setDetailsStatus("failed");
    }
  }

  async function iterateBrief(instruction: string) {
    if (!worldBrief || briefIterating) return;
    setBriefIterating(true);
    setBriefIterationError("");
    try {
      const result = await onReviseWorldBrief({
        brief: worldBrief, instruction, worldPrompt,
        previousInstructions: briefReplies.map(({ instruction: past }) => past),
      });
      setBriefState({ brief: result.brief, seed: worldPrompt });
      setBriefInstruction("");
      setBriefReplies((current) => [...current, { instruction, reply: result.reply }]);
      const previousSummaries = new Map([...worldBrief.startingCharacters, ...worldBrief.publicFigures].map((entity) => [entity.name, entity.summary]));
      const rewrittenNames = new Set([...result.brief.startingCharacters, ...result.brief.publicFigures]
        .filter((entity) => previousSummaries.has(entity.name) && previousSummaries.get(entity.name) !== entity.summary)
        .map((entity) => entity.name));
      if (rewrittenNames.size) {
        for (const name of rewrittenNames) briefPainted.current.delete(name);
        setBriefPortraits((current) => Object.fromEntries(Object.entries(current).filter(([name]) => !rewrittenNames.has(name))));
      }
      if (autoPaintBriefCast) {
        const revisedWorldContext = [worldPrompt, renderWorldBrief(result.brief)].filter(Boolean).join("\n\n");
        for (const entity of result.brief.startingCharacters) paintBriefEntity(entity, revisedWorldContext);
      }
    } catch {
      setBriefIterationError("The change could not be applied. Check your key or model, then try again.");
    } finally {
      setBriefIterating(false);
    }
  }

  async function deriveSheet(tweakRequest?: string) {
    if (!hasKey) {
      if (tweakRequest) throw new Error("A key is required to revise the sheet.");
      return;
    }
    // A sheet being replaced is out of date: it must not be saved with the draft.
    if (!tweakRequest) setSheet(undefined);
    setSheetDeriving(true);
    try {
      const proposal = await onDeriveSheet({
        worldPrompt: fullWorldPrompt,
        characterPrompt,
        properties: profile,
        difficulty,
        ...(tweakRequest && sheet ? { currentSheet: { mechanics: sheet.mechanics, startingInventory: sheet.startingInventory }, tweakRequest } : {}),
      });
      setSheet(proposal);
      setSheetDifficulty(difficulty);
      setSheetError("");
      setSheetInputKey(sheetInputKeyFor(fullWorldPrompt, characterPrompt, properties));
    } catch (error) {
      if (tweakRequest) throw error;
      setSheetError("The sheet could not be drafted. Check your key or model, then try again.");
    } finally {
      setSheetDeriving(false);
    }
  }

  async function finishBegin(assessment?: CharacterWorldFitAssessment | null) {
    const worldFitNote = assessment?.hasConcerns
      ? `${assessment.warning} Possible consequences: ${assessment.consequences}`
      : undefined;
    const worldCast = briefIsCurrent && worldBrief
      ? worldBrief.startingCharacters.filter((entity) => entity.name !== playingAs).map((entity) => ({ name: entity.name, summary: entity.summary, ...(briefPortraits[entity.name] ? { portrait: briefPortraits[entity.name] } : {}) }))
      : undefined;
    await onBegin(fullWorldPrompt, characterPrompt, profile, portrait, worldFitNote, {
      difficulty, sheet, worldCast,
      ...(briefIsCurrent && worldBrief?.systemPressures?.length ? { systemPressures: worldBrief.systemPressures } : {}),
    });
  }

  async function advance() {
    if (actionBusy) return;
    if (step === 1 && worldPrompt) {
      setStep(2);
      if (hasKey && (!briefState || briefState.seed !== worldPrompt)) void generateBrief();
    } else if (step === 2) {
      setStep(3);
      void loadSuggestions();
    } else if (step === 3 && characterPrompt) {
      if (!properties.gender) return;
      if (!hasKey) {
        onSettings();
        return;
      }
      if (!matchedFit) {
        setAdvanceChecking(true);
        try {
          const assessment = await runFitCheck(fitKey, fullWorldPrompt, physicalProperties);
          if (assessment && !assessment.hasConcerns) setStep(4);
        } finally {
          setAdvanceChecking(false);
        }
        return;
      }
      setStep(4);
    } else if (step === 4) {
      setStep(5);
      const inputKey = sheetInputKeyFor(fullWorldPrompt, characterPrompt, properties);
      if (!sheet || sheetDifficulty !== difficulty || sheetInputKey !== inputKey) void deriveSheet();
    } else if (step === 5) {
      await finishBegin(matchedFit?.assessment);
    }
  }


  function convertStoredMeasurement(kind: MeasurementKind, value: string, fromSystem: MeasurementSystem, toSystem: MeasurementSystem): string {
    const trimmed = value.trim();
    if (!trimmed || fromSystem === toSystem) return value;
    let canonical = measurementCanonicals[kind];
    if (canonical === undefined) canonical = parseMeasurement(kind, trimmed, fromSystem);
    if (canonical === undefined) return value;
    setMeasurementCanonicals((current) => ({ ...current, [kind]: canonical }));
    return formatMeasurement(kind, canonical, toSystem);
  }

  function updateMeasurementValue(kind: MeasurementKind, value: string) {
    setMeasurementCanonicals((current) => ({ ...current, [kind]: parseMeasurement(kind, value, measurementSystems[kind]) }));
    setProperties({ ...properties, [kind]: value });
  }

  function setPlayerGender(gender: string) {
    setGenderSource("player");
    setProperties((current) => ({ ...current, gender }));
  }

  function updateMeasurementSystem(kind: MeasurementKind, system: MeasurementSystem) {
    const currentSystem = measurementSystems[kind];
    if (currentSystem === system) return;
    setMeasurementSystems((current) => ({ ...current, [kind]: system }));
    const value = properties[kind];
    if (value?.trim()) {
      const converted = convertStoredMeasurement(kind, value, currentSystem, system);
      setProperties((current) => ({ ...current, [kind]: converted }));
    } else {
      setMeasurementCanonicals((current) => ({ ...current, [kind]: undefined }));
    }
  }

  function applyAssistantResult(result: SetupAssistantResult) {
    if (result.draftChanged) setDraft(result.draft);
    if (isCharacter && result.characterProperties) {
      const updates = normalizeAssistantProperties(result.characterProperties, measurementSystems);
      setMeasurementCanonicals((current) => {
        const next = { ...current };
        for (const kind of ["height", "weight"] as const) {
          if (updates[kind] !== undefined) next[kind] = parseMeasurement(kind, updates[kind], measurementSystems[kind]);
        }
        return next;
      });
      setProperties((current) => ({
        ...current,
        ...updates,
        ...(genderSourceRef.current === "player" ? { gender: current.gender } : {}),
      }));
      if (updates.gender !== undefined && genderSourceRef.current !== "player") setGenderSource("assistant");
    }
  }

  function restoreSnapshot(snapshot: SetupSnapshot) {
    setDraft(snapshot.draft);
    if (isCharacter) {
      setMeasurementCanonicals({
        height: parseMeasurement("height", snapshot.properties.height ?? "", measurementSystems.height),
        weight: parseMeasurement("weight", snapshot.properties.weight ?? "", measurementSystems.weight),
      });
      setProperties(snapshot.properties);
      setGenderSource(snapshot.genderSource ?? (snapshot.properties.gender ? "player" : undefined));
      genderSourceWasRecorded.current = snapshot.genderSource !== undefined;
    }
  }

  const draftNotice = (unsavedParts.text || unsavedParts.art) && <p role="status" className="fixed inset-x-0 top-16 z-40 mx-auto w-fit max-w-[90vw] rounded-full border border-rose-400/40 bg-stone-950/95 px-4 py-1.5 text-sm text-rose-300">
    Draft not saved in this browser. Keep this tab open.
  </p>;

  if (step === 4 || step === 5) {
    return (
      <main className="mx-auto flex w-full max-w-5xl flex-1 items-start px-5 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-8 sm:px-8 lg:pt-12">
        {draftNotice}
        <div className="w-full">
          <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="rounded-full border border-stone-700 px-2 py-1 text-stone-300">Step {step} of 5</span></p>
          <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">
            {step === 4 ? "Difficulty" : "Character Sheet"}
            {step === 5 && <InfoTip label="About the character sheet" text="The adjudicator drafted your sheet from the world and your concept. Reshape it with words; the difficulty decides what is allowed." />}
          </h1>
          {step === 4 && <p className="mt-4 max-w-2xl leading-relaxed text-stone-300">
            Choose how strictly the world resists you. This shapes the dice, the sheet, and what the narrator allows.
          </p>}
          <div className="mt-8">
            {step === 4
              ? <DifficultyStep value={difficulty} onChange={setDifficulty} disabled={busy} />
              : <>
                  {sheetError && !sheet ? <div role="alert" className="journal-card mb-4 space-y-3 border-red-400/40 text-sm text-red-200">
                    <p>{sheetError}</p>
                    <p className="text-stone-300">Retry, check AI settings, or go back and simplify the character concept.</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="button button-primary px-3 py-1.5" disabled={sheetDeriving} onClick={() => void deriveSheet()}>Retry sheet</button>
                      <button type="button" className="button px-3 py-1.5" onClick={onSettings}>Open settings</button>
                      <button type="button" className="button px-3 py-1.5" disabled={busy} onClick={() => setStep(3)}>Revise character</button>
                    </div>
                  </div> : <SheetStep proposal={sheetDifficulty === difficulty ? sheet : undefined} explanation={sheetDifficulty === difficulty && sheet ? sheet.explanation : ""}
                    adjustments={sheetDifficulty === difficulty && sheet ? sheet.adjustments : []} deriving={sheetDeriving} difficulty={difficulty}
                    instruction={sheetInstruction} onInstructionChange={setSheetInstruction}
                    onTweak={async (instruction) => { await deriveSheet(instruction); }} />}
                </>}
          </div>
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-800 bg-[#14110f]/95 px-5 py-3 backdrop-blur sm:px-8" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
              <button className="button" type="button" disabled={busy || sheetDeriving} onClick={() => setStep(step === 5 ? 4 : 3)}><ArrowLeft size={16} /> Back</button>
              <button type="button" className="button button-primary ml-auto" disabled={busy || sheetDeriving || (step === 5 && !sheet)} onClick={() => void advance()}>
                {step === 4 ? "Next" : locked ? "Please wait…" : "Begin Story"} <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      </main>
    );
  }

  if (isDetails) {
    return (
      <main className="mx-auto flex w-full max-w-4xl flex-1 items-start px-5 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-8 sm:px-8 lg:pt-12">
        {draftNotice}
        <div className="w-full">
          <div className="max-w-3xl">
            <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="rounded-full border border-stone-700 px-2 py-1 text-stone-300">Step {step} of 5</span></p>
            <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">
              World Details
              <InfoTip label="About world details" text="Your seed, expanded into the world's canonical brief. Shape it with plain words (add magic, rename a queen, introduce clockwork) and paint the faces the story will remember." />
            </h1>
          </div>
          <div className="mt-8">
            <WorldBriefStep brief={worldBrief} status={detailsStatus} stale={briefIsStale}
              iterating={briefIterating} replies={briefReplies} iterationError={briefIterationError}
              portraits={briefPortraits} portraitBusy={briefPortraitBusy}
              hasKey={hasKey} busy={busy} instruction={briefInstruction} onInstructionChange={setBriefInstruction}
              onIterate={iterateBrief} onRegenerate={() => void generateBrief()} onPaint={paintBriefEntity} />
          </div>
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-800 bg-[#14110f]/95 px-5 py-3 backdrop-blur sm:px-8" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
            <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3">
              <p className="mr-auto hidden text-xs leading-relaxed text-stone-500 sm:block sm:max-w-md">This brief becomes canonical lore the narrator reads. Painted portraits follow the cast into the campaign.</p>
              <div className="ml-auto flex items-center gap-3">
                <button className="button" type="button" disabled={busy} onClick={() => setStep(1)}><ArrowLeft size={16} /> Back</button>
                <button type="button" className="button button-primary" disabled={actionBusy || !canAdvance} onClick={() => void advance()}>
                  Next <ArrowRight size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-1 items-start px-5 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-8 sm:px-8 lg:pt-12">
      {draftNotice}
      <div className="w-full">
        <div className="max-w-3xl">
          <p className="eyebrow mb-5"><Feather aria-hidden="true" size={15} /> A new story <span className="rounded-full border border-stone-700 px-2 py-1 text-stone-300">Step {step} of 5</span></p>
          <h1 className="font-serif text-4xl tracking-tight sm:text-6xl">
            {isWorld ? "World Settings" : "Character Setup"}
            <InfoTip label={`About ${isWorld ? "world settings" : "character setup"}`} text={isWorld
              ? "Tell the assistant what you want and it writes the setting for you. Edit the draft by hand whenever you like."
              : "Tell the assistant who you want to play and it fills in the character for you. Edit anything by hand whenever you like."} />
          </h1>
        </div>

        {isCharacter && briefIsCurrent && worldBrief && worldBrief.startingCharacters.length > 0 && <section aria-label="Play as a starting character" className="mt-8 space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Begin as one of the world&#39;s starting characters, or invent your own
            <InfoTip label="About starting characters" text="Their painted portrait and concept are yours now — reshape anything below. They will not appear as an NPC in your story." />
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {worldBrief.startingCharacters.map((entity) => {
              const selected = playingAs === entity.name;
              const painted = briefPortraits[entity.name];
              return <li key={entity.name}>
                <button type="button" aria-pressed={selected} onClick={() => adoptCastCharacter(entity)} disabled={busy}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3! py-2.5! text-left transition hover:border-amber-200/50 disabled:opacity-60 ${selected ? "border-amber-300/70 bg-amber-950/25" : "border-stone-700 bg-stone-900/50"}`}>
                  {painted
                    ? <img src={painted} alt="" className="h-11 w-11 shrink-0 rounded-full border border-stone-600 object-cover" />
                    : <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-dashed border-stone-600 text-stone-500"><Feather size={15} aria-hidden="true" /></span>}
                  <span className="min-w-0">
                    <span className="block truncate font-serif text-base text-stone-100">{entity.name}</span>
                    <span className="line-clamp-2 block text-[11px] leading-snug text-stone-400">{entity.summary}</span>
                  </span>
                  {selected && <span className="ml-auto shrink-0 rounded-full border border-amber-300/60 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-200">Playing</span>}
                </button>
              </li>;
            })}
            <li>
              <button type="button" aria-pressed={!playingAs} onClick={chooseCustomCharacter} disabled={busy}
                className={`flex h-full w-full items-center justify-center gap-2 rounded-xl border border-dashed px-3! py-2.5! text-sm transition hover:border-stone-500 hover:text-stone-200 disabled:opacity-60 ${!playingAs ? "border-amber-300/60 text-amber-100" : "border-stone-700 text-stone-400"}`}>
                <Feather size={14} aria-hidden="true" /> Create your own character
              </button>
            </li>
          </ul>
        </section>}

        {isCharacter && playingAs && <section aria-label="Your starting character" className="journal-card mt-8 flex items-center gap-4">
          {briefPortraits[playingAs]
            ? <img src={briefPortraits[playingAs]} alt="" className="h-20 w-16 shrink-0 rounded-lg border border-stone-700 object-cover" />
            : <span className="grid h-20 w-16 shrink-0 place-items-center rounded-lg border border-dashed border-stone-700 text-stone-500"><Feather size={18} aria-hidden="true" /></span>}
          <div className="min-w-0">
            <p className="font-serif text-xl text-stone-100">{playingAs}</p>
            <p className="mt-1 text-sm leading-relaxed text-stone-400">{worldBrief?.startingCharacters.find((entity) => entity.name === playingAs)?.summary}</p>
            <p className="mt-2 text-xs text-stone-500">Their concept and portrait are set. The sheet is derived from who they are — continue when ready.</p>
            <label className="mt-3 flex items-center gap-2 text-sm font-medium text-stone-300">
              <span className="shrink-0">Gender <span className="text-amber-300" aria-hidden="true">*</span></span>
              <select required className="field block w-40 min-w-0 px-2.5! py-1.5! text-sm" value={properties.gender ?? ""} disabled={busy}
                onChange={(event) => setPlayerGender(event.target.value)}>
                <option value="" disabled>Select</option>
                {CHARACTER_GENDERS.map((gender) => <option key={gender} value={gender}>{gender}</option>)}
              </select>
            </label>
          </div>
        </section>}

        {(isWorld || !playingAs) && <div className="mt-8 grid gap-5 lg:grid-cols-[minmax(22rem,28rem)_minmax(0,1fr)]">
          <SetupAssistantChat kind={kind} draft={draft} properties={isCharacter ? profile : {}} genderSource={isCharacter ? genderSource : undefined}
            hasKey={hasKey} disabled={busy} onSettings={onSettings}
            chats={chats} onChatsChange={setChats} inputs={assistantInputs} onInputsChange={setAssistantInputs}
            onBusyChange={setAssistantBusy} onApply={applyAssistantResult} onRestore={restoreSnapshot}
            onSubmit={async (instruction, history, onProgress) => {
              const result = await onAssistant(kind, {
                instruction,
                history,
                draft,
                world: isCharacter ? fullWorldPrompt : undefined,
                characterProperties: isCharacter ? profile : undefined,
                onProgress,
              });
              if (!isCharacter || !result.characterProperties) return result;
              return { ...result, characterProperties: normalizeAssistantProperties(result.characterProperties, measurementSystems) };
            }} />

          <section className="journal-card flex h-full flex-col space-y-4" aria-label={isWorld ? "World draft" : "Character draft"}>
            {isCharacter && <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <label className="space-y-1 text-sm font-medium text-stone-300">
                  <span className="block">Name</span>
                  <input className="field block w-full min-w-0 px-2.5! py-2! text-sm" value={properties.name ?? ""} placeholder="Ari Vance" disabled={busy}
                    onChange={(event) => setProperties({ ...properties, name: event.target.value })} />
                </label>
                <label className="space-y-1 text-sm font-medium text-stone-300">
                  <span className="block">Gender <span className="text-amber-300" aria-hidden="true">*</span><span className="sr-only"> required</span></span>
                  <select required className="field block w-full min-w-0 px-2.5! py-2! text-sm" value={properties.gender ?? ""} disabled={busy}
                    onChange={(event) => setPlayerGender(event.target.value)}>
                    <option value="" disabled>Select</option>
                    {CHARACTER_GENDERS.map((gender) => <option key={gender} value={gender}>{gender}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-[5.5rem_minmax(0,17rem)_minmax(0,13rem)]">
                <label className="order-2 space-y-1 text-sm font-medium text-stone-300 sm:order-1">
                  <span className="block">Age</span>
                  <input className="field block w-full min-w-0 px-2.5! py-2! text-sm" inputMode="numeric" value={properties.age ?? ""} placeholder="28" disabled={busy}
                    onChange={(event) => setProperties({ ...properties, age: event.target.value })} />
                </label>
                <div className="order-1 col-span-3 space-y-1 text-sm font-medium text-stone-300 sm:order-2 sm:col-span-1">
                  <span className="block">Height</span>
                  <MeasurementInput kind="height" label="Height" value={properties.height ?? ""} system={measurementSystems.height} disabled={busy}
                    onValueChange={(value) => updateMeasurementValue("height", value)}
                    onSystemChange={(system) => updateMeasurementSystem("height", system)} />
                </div>
                <div className="order-3 col-span-2 space-y-1 text-sm font-medium text-stone-300 sm:col-span-1">
                  <span className="block">Weight</span>
                  <MeasurementInput kind="weight" label="Weight" value={properties.weight ?? ""} system={measurementSystems.weight} disabled={busy}
                    onValueChange={(value) => updateMeasurementValue("weight", value)}
                    onSystemChange={(system) => updateMeasurementSystem("weight", system)} />
                </div>
              </div>
            </div>}
            {isCharacter && !properties.gender && <p className="text-xs text-stone-500">None is for beings without a biological gender.</p>}
            {isCharacter && checkingFit && <p role="status" className="text-xs text-stone-400">Checking whether age, gender, height, and weight fit this world…</p>}
            {isCharacter && fitWarning && <div role="alert" className="rounded-lg border border-amber-400/35 bg-amber-950/25 px-3 py-2 text-sm text-amber-100">
              <p className="font-medium">World-fit warning</p>
              <p className="mt-1 leading-relaxed">{fitWarning.warning}</p>
              <p className="mt-1 leading-relaxed text-amber-200/90">Possible consequences: {fitWarning.consequences}</p>
              <p className="mt-1 text-xs text-amber-100/70">You can still proceed; the world may treat this as unnatural.</p>
              <button type="button" className="button button-primary mt-3 px-3 py-1.5 text-sm" disabled={busy} onClick={() => void advance()}>Proceed Anyway <ArrowRight size={14} /></button>
            </div>}
            {isCharacter && fitCheckFailed && <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border border-stone-700 px-3 py-2 text-sm text-stone-300">
              <span>The world-fit check could not complete.</span>
              <button type="button" className="subtle-button text-amber-200" disabled={busy} onClick={() => void advance()}>Proceed without it</button>
            </div>}
            <label htmlFor="setup-draft" className="block text-sm font-medium text-stone-300">{isWorld ? "World description" : "Character description"}</label>
            <textarea key={step} id="setup-draft" rows={isCharacter ? 8 : 9}
              className="field field-sizing-content block min-h-28 scroll-mt-12 w-full flex-1 resize-none leading-relaxed placeholder:text-stone-500 disabled:opacity-70 sm:min-h-56"
              placeholder={"The assistant writes here. You can also write it yourself."}
              value={draft} disabled={busy} onChange={(event) => setDraft(event.target.value)} />
            <SetupPromptTools key={kind + String(step)} kind={kind} draft={draft} setDraft={setDraft} disabled={busy}
              customSuggestions={isCharacter ? currentSuggestions?.pills : undefined}
              suggestionStatus={isCharacter ? currentSuggestions?.status : undefined}
              onRefreshSuggestions={isCharacter && hasKey ? () => void loadSuggestions(true) : undefined} />
            {isCharacter && <SetupPortrait portrait={portrait} onChange={setPortrait} locked={busy} canGenerate={Boolean(characterPrompt)} onPendingChange={setPortraitBusy}
              onGenerate={async () => {
                if (!hasKey) { onSettings(); return; }
                return onGeneratePortrait(fullWorldPrompt, characterPrompt, physicalProperties);
              }}
              onTweak={async (instruction) => {
                if (!hasKey) { onSettings(); return; }
                if (!portrait) return;
                return onTweakPortrait(fullWorldPrompt, characterPrompt, physicalProperties, portrait, instruction);
              }} />}
          </section>
          </div>}

        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-800 bg-[#14110f]/95 px-5 py-3 backdrop-blur sm:px-8" style={{ paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom))" }}>
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
            {isWorld && draft.trim() && <p className="mr-auto hidden text-xs leading-relaxed text-stone-500 sm:block">Review the world draft or refine it with the assistant, then continue to the world details.</p>}
            {isCharacter && <button className="button" type="button" disabled={busy} onClick={() => setStep(2)}><ArrowLeft size={16} /> Back</button>}
            {!(isWorld ? worldPrompt : characterPrompt) && <span className="min-w-0 flex-1 text-right text-xs text-stone-400 sm:text-sm">Send a prompt or write a draft to continue.</span>}
            {characterPrompt && missingRequiredGender && <span className="ml-auto text-sm text-stone-400">Choose a gender to continue.</span>}
            <button type="button" className="button button-primary ml-auto" disabled={actionBusy || !canAdvance} onClick={() => void advance()}>
              {isWorld ? "Next" : checkingFit ? "Checking world fit…" : fitWarning ? "Proceed Anyway" : fitCheckFailed ? "Proceed without fit check" : locked ? "Please wait…" : "Next"} <ArrowRight size={16} />
            </button>
          </div>
        </div>
        {!hasKey && <p className="mt-6 text-sm text-stone-400">To play, <button type="button" className="accent underline underline-offset-4" onClick={onSettings}>add a Google AI Studio key</button>.</p>}
        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-stone-800 pt-4 text-sm text-stone-400">
          <span>Already have a campaign file?</span>
          <ImportSaveButton onImport={onImport} disabled={locked} />
        </div>
      </div>
    </main>
  );
}
