"use client";

import { describeTurnFailure } from "@/lib/turnFailure";
import { ChevronLeft, ChevronRight, ArrowDown, ArrowUp, Bookmark, BookOpen, Bug, ChevronDown, Download, FastForward, House, ImagePlus, Info, LoaderCircle, MessageCircle, MoreHorizontal, Music, Package, Pause, Pencil, Play, Quote, RefreshCw, Rewind, Settings, Swords, UserRound, Volume2, X, Dices } from "lucide-react";
import { memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { createCharacterMatcher } from "@/lib/characterLinks";
import { mergeRefreshedCampaigns } from "@/lib/campaignRefresh";
import { parseDialogue } from "@/lib/dialogue";
import { singleActionVectorPairs } from "@/lib/parser";
import {
  deleteSceneImages, exportSessionBundle, importSessionBundle, loadActiveSessionId, loadApiKey, loadModelConfig, loadSessions,
  clearSessionDeleted, deleteAudioAssets, loadActionDeckOpen, loadActionDraft, loadSuggestionCombineHintDismissed, loadUiConfig, retireSession, saveActionDeckOpen, saveActionDraft, saveSuggestionCombineHintDismissed, saveActiveSessionId, saveApiKey, saveAudioAsset, saveModelConfig, saveSceneImage, saveSession, saveSessions, saveUiConfig, subscribeCampaignChanges, loadPlayerProfile, savePlayerProfile } from "@/lib/storage";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, DEFAULT_UI_CONFIG, type CharacterFacts, type CharacterSetupProperties, type ChatMessage, type ConversationShift, type GameSession, type InlineThought, type MusicMood, type StoryBlock, type UiConfig, type VectorKind } from "@/lib/types";
import type { GenerationCostReporter } from "@/lib/generationCosts";
import { drainQueuedGenerationCosts, flushQueuedGenerationCosts, queuedGenerationCostSessionIds, sessionGenerationCostReporter } from "@/lib/generationCostQueue";
import { campaignSceneImageIds, ownedImageIds } from "@/lib/sessionImages";
import { askGmChat, assessCharacterWorldFit, assessConversationShift, bakePlayerAction, deriveCharacterSheet, generateCampaignTitle, generateCharacterSuggestions, generateMusicTheme, generateReferencePortrait, generateWorldBrief, reviseWorldBrief, reviseReferencePortrait, reviseSetupWithAssistant } from "@/lib/geminiClient";
import { formatRollForDisplay, type CharacterSheetProposal, type DiceRollResult, type GameDifficulty } from "@/lib/dice";
import { DiceCheckDialog } from "./DiceCheckDialog";
import { ownedAudioIds } from "@/lib/sessionAudio";
import { updateDriveSyncState } from "@/lib/driveSyncState";
import { driveSyncBusyStore } from "@/lib/driveSyncBusy";
import { createSharedStore } from "@/lib/sharedStore";
import { advanceTurnProgress, createTurnProgress, formatProgressDuration, TURN_PROGRESS_LABELS, type TurnProgressPhase, type TurnProgressState } from "@/lib/turnProgress";
import { readPortraitUpload } from "./CharacterPortrait";
import { DictationButton } from "./DictationButton";
import { DriveBackupPanel } from "./DriveBackupPanel";
import { PlaytestTools } from "./PlaytestTools";
import { PLAYTEST } from "@/lib/playtest";
import { record as recordPlaytestEvent } from "@/lib/playtestRecorder";
import { DriveBackupSuggestion } from "./DriveBackupSuggestion";
import { useNarrationSpeech, type NarrationPlayback } from "./useNarrationSpeech";
import { useCoarsePointer } from "./useCoarsePointer";
import { WorldMusicPanel } from "./WorldMusicPanel";
import { EditTurnDialog, type TurnDraft } from "./EditTurnDialog";
import { EditInputDialog } from "./EditInputDialog";
import { GmChatPanel } from "./GmChatPanel";
import { FeedbackPanel } from "./FeedbackPanel";
import { installErrorLog } from "@/lib/errorLog";
import { clearSetupDraft, loadSetupDraft, type SetupDraft } from "@/lib/setupDraft";
import { splitDialogueActions, stripStoryMarkup } from "@/lib/dialogue";
import { MainMenu } from "./MainMenu";
import { RenameCampaignDialog } from "./RenameCampaignDialog";
import { SettingsModal } from "./SettingsModal";
import { SetupFlow } from "./SetupFlow";
import { SideDrawer } from "./SideDrawer";
import { InlineThoughtMarker } from "./InlineThoughtMarker";
import { TurnDetails } from "./TurnDetails";
import { ZoomableSceneImage } from "./ZoomableSceneImage";
import { DiceRollReveal, type DiceReveal } from "./DiceRollReveal";
import { Embers } from "./Embers";
import { cancelDiceCheck, closeConversationShift, commitDiceRoll, compressionProposal, confirmChapter, ensureCharacterPortrait, exitDialogue, asksToEndChapter, openConversationShift, paintScene, prepareDiceForTurn, regenerateTurn, rewriteEditedTurnMemory, runDialogueExchange, runTurn, startNarrationRecall, switchTurnVariant, turnRollbackBlockReason, generateCharacterTurnarounds, readTurnaroundGeneration, subscribeTurnaroundGeneration, turnaroundGenerationActive, turnaroundGenerationKey, setCharacterPortrait, deepenInlineThought, revealInlineThought, inferStartingRelationshipsInBackground, inferArrivalRelationshipsInBackground, TurnCommitError, type SessionUpdate } from "./turnPipeline";
import { ConversationShiftDialog } from "./ConversationShiftDialog";
import { StoryBlockFrame } from "./StoryBlockFrame";
import { activeDanger, closingReading, dangerBlocks, inEncounter } from "@/lib/danger";
import { speakerOf } from "@/lib/speaker";
import { UndoDeleteToast } from "./UndoDeleteToast";
import { useStoredImage } from "./useStoredImage";
import { useTurnReadyTitle } from "./useTurnReadyTitle";
import { useWakeLock } from "./useWakeLock";
import { PreviouslyCard } from "./PreviouslyCard";
import { TurnChanges } from "./TurnChanges";
import { ExpandablePortrait } from "./ExpandablePortrait";
import { BrandMark } from "./BrandMark";
import { narratorPromptOptions, resolveActiveNarrator } from "../lib/playerNarrator";
import { fileChatPreferences } from "../lib/narrator";
import { useActiveNarrator } from "./usePlayerProfile";
import { resolvePickedShift } from "@/lib/conversationShift";
import { shouldReleaseSuggestionHold } from "@/lib/suggestionDrawer";
import { combineSuggestions, combinedSuggestionsForSource, queuedPickKind, type SuggestionItem } from "@/lib/suggestions";

function nextTimestampAfter(previous: string): string {
  const previousMs = Date.parse(previous);
  const nextMs = Number.isFinite(previousMs) ? Math.max(Date.now(), previousMs + 1) : Date.now();
  return new Date(nextMs).toISOString();
}

function turnFailureReason(error: unknown): string {
  if (error instanceof TurnCommitError) return error.reason;
  return (error instanceof Error ? error.message : String(error)).slice(0, 400);
}

function turnFailureMessage(error: unknown): string {
  if (error instanceof TurnCommitError && error.reason === "stale") {
    return "The story changed on another device while this turn was being written, so this action wasn't added. Check the latest story before sending it again.";
  }
  return error instanceof TurnCommitError ? error.message : describeTurnFailure(error);
}

type CampaignsState = {
  sessions: GameSession[];
  activeId: string | null;
  unavailable: boolean;
  loading: boolean;
  /** Saved campaigns that failed validation and are not shown. */
  unreadable?: number;
};

async function readInitialCampaigns(): Promise<CampaignsState> {
  let unreadable = 0;
  const sessions = await loadSessions((count) => { unreadable = count; });
  const savedId = loadActiveSessionId();
  return {
    unreadable,
    sessions,
    activeId: sessions.find(({ id }) => id === savedId)?.id ?? null,
    unavailable: false,
    loading: false,
  };
}

const unloadedCampaigns: CampaignsState = { sessions: [], activeId: null, unavailable: false, loading: true };
const campaignStore = createSharedStore<CampaignsState>(() => ({ ...unloadedCampaigns }));
const serverCampaigns: CampaignsState = { ...unloadedCampaigns };

function readServerCampaigns(): CampaignsState {
  return serverCampaigns;
}

let initialCampaignLoad: Promise<void> | null = null;

function ensureCampaignsLoaded(): Promise<void> {
  if (!initialCampaignLoad) {
    initialCampaignLoad = readInitialCampaigns().then(
      (state) => campaignStore.write(state),
      () => campaignStore.write({ sessions: [], activeId: null, unavailable: true, loading: false }),
    );
  }
  return initialCampaignLoad;
}

let campaignRefresh: Promise<void> | null = null;
let campaignRefreshAgain = false;
let refreshAfterDriveSync = false;

function refreshCampaignsFromStorage(): Promise<void> {
  if (campaignRefresh) {
    campaignRefreshAgain = true;
    return campaignRefresh;
  }
  campaignRefresh = (async () => {
    do {
      campaignRefreshAgain = false;
      try {
        const refreshBaseline = new Map(campaignStore.read().sessions.map((session) => [session.id, session]));
        let unreadable = 0;
        const storedSessions = await loadSessions((count) => { unreadable = count; });
        const current = campaignStore.read();
        const sessions = mergeRefreshedCampaigns(storedSessions, current.sessions, refreshBaseline);
        const activeId = current.activeId && sessions.some(({ id }) => id === current.activeId) ? current.activeId : null;
        campaignStore.write({ ...current, sessions, activeId, unreadable, unavailable: false, loading: false });
      } catch {
        const current = campaignStore.read();
        campaignStore.write({ ...current, unavailable: true, loading: false });
      }
    } while (campaignRefreshAgain);
  })().finally(() => {
    campaignRefresh = null;
  });
  return campaignRefresh;
}

function readSettings() {
  let apiKey = "";
  try {
    apiKey = loadApiKey() ?? "";
    return { apiKey, models: loadModelConfig(), ui: loadUiConfig(), unavailable: false };
  } catch {
    return { apiKey, models: { ...DEFAULT_MODEL_CONFIG }, ui: { ...DEFAULT_UI_CONFIG }, unavailable: true };
  }
}

type CharacterLinks = {
  match: ReturnType<typeof createCharacterMatcher>;
  characters: readonly Pick<CharacterFacts, "id" | "name" | "referenceImageId" | "isPlayer">[];
  onCharacter: (id: string) => void;
};
const emptyCharacters: CharacterLinks["characters"] = [];

const worldMusicMoods: MusicMood[] = ["calm", "tension"];

function LinkedText({ text, match, onCharacter }: { text: string } & CharacterLinks) {
  return <>{text.split(/(\*[^*\s](?:[^*\n]*[^*\s])?\*)/g).map((part, index) => {
    const emphasized = index % 2 === 1;
    const content = emphasized ? part.slice(1, -1) : part;
    const linked = match(content).map(({ text: partText, characterId }, partIndex) => characterId
      ? <button key={partIndex} type="button" className="inline cursor-pointer text-amber-300/95 underline decoration-amber-400/40 underline-offset-4 transition-colors hover:text-amber-200 hover:decoration-amber-300"
          onClick={() => onCharacter(characterId)}>{partText}</button>
      : partText);
    return emphasized ? <em key={index}>{linked}</em> : <span key={index}>{linked}</span>;
  })}</>;
}

type ThoughtPresentation = {
  markerThoughts: Map<string, InlineThought>;
  messageId: string;
  gmMode: boolean;
  onDeepen?: (messageId: string, thoughtId: string) => Promise<string | null>;
  onReveal?: (messageId: string, thoughtId: string) => Promise<string | null>;
};

function addThoughtMarkers(text: string, thoughts: InlineThought[] | undefined, enabled: boolean): { text: string; markerThoughts: Map<string, InlineThought> } {
  const markerThoughts = new Map<string, InlineThought>();
  if (!enabled || !thoughts?.length) return { text, markerThoughts };
  let marked = text;
  const paragraphEnd = (offset: number) => {
    const end = text.indexOf("\n\n", offset);
    return end < 0 ? text.length : end;
  };
  for (const thought of [...thoughts].sort((a, b) => b.offset - a.offset)) {
    let offset = Math.max(0, Math.min(text.length, thought.offset));
    const tagStart = text.lastIndexOf("<", offset);
    const tagClose = text.lastIndexOf(">", offset);
    if (tagStart > tagClose && tagStart !== offset) {
      const tagEnd = text.indexOf(">", tagStart);
      const tag = text.slice(tagStart, tagEnd + 1);
      if (/^<\s*speech\b/i.test(tag) && !/^<\s*\//.test(tag)) {
        const speechEnd = text.indexOf("</speech>", tagEnd + 1);
        offset = speechEnd < 0 ? tagEnd + 1 : speechEnd + "</speech>".length;
      } else offset = paragraphEnd(offset);
    }
    if (((text.slice(0, offset).match(/\*\*/g) ?? []).length % 2) === 1) offset = paragraphEnd(offset);
    const marker = `\uE000${thought.id}\uE001`;
    marked = marked.slice(0, offset) + marker + marked.slice(offset);
    markerThoughts.set(thought.id, thought);
  }
  return { text: marked, markerThoughts };
}

function LinkedTextWithThoughts({ text, presentation, ...links }: { text: string; presentation?: ThoughtPresentation } & CharacterLinks) {
  if (!presentation?.markerThoughts.size) return <LinkedText text={text} {...links} />;
  const parts = text.split(/(\uE000[^\uE001]+\uE001)/g);
  return <>{parts.map((part, index) => {
    const thoughtId = /^\uE000([^\uE001]+)\uE001$/.exec(part)?.[1];
    const thought = thoughtId ? presentation.markerThoughts.get(thoughtId) : undefined;
    if (!thought) return <LinkedText key={index} text={part} {...links} />;
    const characterName = links.characters.find(({ id }) => id === thought.characterId)?.name ?? thought.characterId;
    return <InlineThoughtMarker key={thought.id} thought={thought} characterName={characterName}
      gmMode={presentation.gmMode}
      onDeepen={presentation.onDeepen ? () => presentation.onDeepen!(presentation.messageId, thought.id) : undefined}
      onReveal={presentation.onReveal ? () => presentation.onReveal!(presentation.messageId, thought.id) : undefined} />;
  })}</>;
}

function DialoguePortrait({ character }: { character: Pick<CharacterFacts, "id" | "name" | "referenceImageId"> }) {
  const image = useStoredImage(character.referenceImageId);
  if (image) return <ExpandablePortrait src={image} alt={`Reference portrait of ${character.name}`} sizes="28px"
    className="relative mt-1 grid size-7 shrink-0 place-items-center overflow-hidden rounded-full border border-amber-200/25 bg-stone-950/60" />;
  return <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-full border border-stone-700 bg-stone-950/60 text-[11px] font-semibold text-stone-400" aria-hidden="true">
    {character.name.trim().charAt(0).toUpperCase() || "?"}
  </span>;
}

function DialogueBubble({ quote, speakerId, speakerName, match, characters, onCharacter, presentation }: {
  quote: string;
  speakerId?: string;
  speakerName?: string;
  presentation?: ThoughtPresentation;
} & CharacterLinks) {
  const speaker = speakerId ? characters.find((character) => character.id === speakerId) : undefined;
  const displayName = speaker?.name ?? speakerName;
  return <div className="dialogue-line">
    {speaker ? <DialoguePortrait character={speaker} /> : displayName
      ? <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-full border border-stone-700 bg-stone-950/60 text-[11px] font-semibold text-stone-400" aria-hidden="true">
          {displayName.trim().charAt(0).toUpperCase() || "?"}
        </span>
      : <Quote size={15} className="mt-2 shrink-0 text-stone-500" aria-hidden="true" />}
    <blockquote>
      <p>“<LinkedTextWithThoughts text={quote} presentation={presentation} match={match} characters={characters} onCharacter={onCharacter} />”</p>
      {displayName && <cite>{speaker
        ? <button type="button" onClick={() => onCharacter(speaker.id)}>{speaker.name}</button>
        : displayName}</cite>}
    </blockquote>
  </div>;
}

const ProseParagraph = memo(function ProseParagraph({ text, match, characters, onCharacter, presentation }: { text: string; presentation?: ThoughtPresentation } & CharacterLinks) {
  const pieces = useMemo(() => parseDialogue(text, match), [text, match]);
  return <div>
    {pieces.map((piece, pieceIndex) => piece.kind === "dialogue"
      ? <DialogueBubble key={pieceIndex} quote={piece.quote} speakerId={piece.speakerId} speakerName={piece.speaker} match={match} characters={characters} onCharacter={onCharacter} presentation={presentation} />
      : piece.text.trim() ? <p key={pieceIndex}><LinkedTextWithThoughts text={piece.text.trim()} presentation={presentation} match={match} characters={characters} onCharacter={onCharacter} /></p> : null)}
  </div>;
});

const Prose = memo(function Prose({ text, inlineThoughts, gmMode, messageId, onDeepen, onReveal, ...links }: {
  text: string;
  inlineThoughts?: InlineThought[];
  gmMode?: boolean;
  messageId?: string;
  onDeepen?: ThoughtPresentation["onDeepen"];
  onReveal?: ThoughtPresentation["onReveal"];
} & CharacterLinks) {
  const enabled = gmMode ? Boolean(onDeepen) : Boolean(onReveal);
  const marked = useMemo(() => addThoughtMarkers(text, inlineThoughts, enabled), [text, inlineThoughts, enabled]);
  const paragraphs = useMemo(() => marked.text.replaceAll("**", "").split(/\n[ \t]*\n/), [marked.text]);
  const presentation = messageId && enabled ? { ...marked, messageId, gmMode: Boolean(gmMode), onDeepen, onReveal } : undefined;
  return <div className="narrative">{paragraphs.map((paragraph, index) => <ProseParagraph key={index} text={paragraph} presentation={presentation} {...links} />)}</div>;
});

const DialogueProse = memo(function DialogueProse({ text, match, characters, onCharacter, inlineThoughts, gmMode, messageId, onDeepen, onReveal }: {
  text: string;
  inlineThoughts?: InlineThought[];
  gmMode?: boolean;
  messageId?: string;
  onDeepen?: ThoughtPresentation["onDeepen"];
  onReveal?: ThoughtPresentation["onReveal"];
} & CharacterLinks) {
  const enabled = gmMode ? Boolean(onDeepen) : Boolean(onReveal);
  const marked = useMemo(() => addThoughtMarkers(text, inlineThoughts, enabled), [text, inlineThoughts, enabled]);
  const segments = useMemo(() => marked.text.split(/\n+/).flatMap(splitDialogueActions), [marked.text]);
  const presentation = messageId && enabled ? { ...marked, messageId, gmMode: Boolean(gmMode), onDeepen, onReveal } : undefined;
  return <div className="space-y-1.5">
    {segments.map((segment, index) => {
      if (segment.kind === "narration") return <div key={index} className="narrative"><p><LinkedTextWithThoughts text={segment.text} presentation={presentation} match={match} characters={characters} onCharacter={onCharacter} /></p></div>;
      const speaker = speakerOf(segment.speaker ? `${segment.speaker}: ${segment.text}` : segment.text, characters);
      const words = speaker?.words ?? `${segment.speaker ? `${segment.speaker}: ` : ""}${segment.text}`;
      return <p key={index} className="text-[0.95rem] leading-snug text-stone-200">
        {speaker && <span className={`mr-1.5 text-[0.7rem] font-semibold uppercase tracking-wider ${speaker.isPlayer ? "text-sky-300/80" : "text-emerald-300/80"}`}>{speaker.name}</span>}
        <LinkedTextWithThoughts text={words} presentation={presentation} match={match} characters={characters} onCharacter={onCharacter} />
      </p>;
    })}
  </div>;
});

function formatPlaybackTime(seconds = 0): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function fallbackCampaignTitle(worldPrompt: string): string {
  const first = (worldPrompt.split(/\n/)[0] || "Untitled campaign").replace(/[#*_`>]+/g, "").replace(/\s+/g, " ").trim();
  if (first.length <= 48) return first || "Untitled campaign";
  const cut = first.slice(0, 48);
  return (cut.slice(0, cut.lastIndexOf(" ") + 1) || cut).trim() || "Untitled campaign";
}

function chapterWait(session: GameSession): string {
  return activeDanger(session) ? "The chapter can end once the danger is over." : "The chapter can end once the conversation is over.";
}

/** Groups the messages of each story block, keeping an open block visible before anyone has spoken in it. */
function storySegments({ activeMessages, storyBlocks }: Pick<GameSession, "activeMessages" | "storyBlocks">): Array<{ block?: StoryBlock; messages: ChatMessage[] }> {
  const segments: Array<{ block?: StoryBlock; messages: ChatMessage[] }> = [];
  const danger = dangerBlocks(activeMessages);
  for (const message of activeMessages) {
    const dangerId = danger.get(message.id);
    const block = dangerId ? { id: dangerId, kind: "danger" as const, people: [] } : storyBlocks?.find(({ id }) => id === message.blockId);
    const last = segments.at(-1);
    if (last && last.block?.id === block?.id) last.messages.push(message);
    else segments.push({ block, messages: [message] });
  }
  const open = storyBlocks?.find(({ ended }) => !ended);
  if (open && !segments.some(({ block }) => block?.id === open.id)) segments.push({ block: open, messages: [] });
  return segments.map((segment, index) => {
    if (segment.block?.kind !== "danger") return segment;
    const reading = closingReading(segment.messages, segments[index + 1]?.messages[0]);
    return { ...segment, block: { ...segment.block, reading, ...(reading?.ended ? { ended: true as const } : {}) } };
  });
}

function useTranscriptPresentation(
  activeMessages: GameSession["activeMessages"] | undefined,
  storyBlocks: GameSession["storyBlocks"],
  characters: CharacterLinks["characters"],
  onCharacter: CharacterLinks["onCharacter"],
) {
  const characterLinks = useMemo(() => ({ match: createCharacterMatcher(characters), characters, onCharacter }), [characters, onCharacter]);
  const segments = useMemo(() => activeMessages ? storySegments({ activeMessages, storyBlocks }) : [], [activeMessages, storyBlocks]);
  const danger = useMemo(() => activeMessages && activeDanger({ activeMessages }), [activeMessages]);
  return { characterLinks, segments, danger };
}

function voiceLabel(speech?: NarrationPlayback): string {
  return speech?.status === "generating" ? "Cancel voice" : speech?.status === "playing" ? "Pause voice"
    : speech?.status === "paused" ? "Resume voice" : speech?.status === "failed" ? "Retry voice" : "Read aloud";
}

function ReplyVoiceButton({ speech, onListen }: { speech?: NarrationPlayback; onListen: () => void }) {
  return <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
    <button className="subtle-button text-amber-100!" type="button" onClick={onListen} aria-pressed={speech?.status === "playing"}>
      {speech?.status === "generating" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />
        : speech?.status === "playing" ? <Pause size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
      {voiceLabel(speech)}
    </button>
    {speech?.status === "failed" && speech.error && <span role="status" className="text-stone-300">{speech.error}</span>}
  </div>;
}

function GmMessage({ message, session, painting, imageError, onPaint, onEdit, onRegenerate, onNavigateVariant, locked, speech, speechControls, onListen, gmMode, onDeepen, onReveal, match, characters, onCharacter, onJournal }: {
  onJournal: (target: JournalTarget) => void;
  message: ChatMessage;
  session: GameSession;
  painting: boolean;
  imageError?: string;
  onPaint: () => void;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onNavigateVariant?: (canonIndex: number) => void;
  locked: boolean;
  speech?: NarrationPlayback;
  speechControls: { seek: (position: number) => void; skip: (seconds: number) => void; setRate: (rate: number) => void };
  onListen: () => void;
  gmMode?: boolean;
  onDeepen?: MessageActions["deepen"];
  onReveal?: MessageActions["reveal"];
} & CharacterLinks) {
  const image = useStoredImage(message.sceneImageId);
  const sceneImageGallery = useMemo(() => campaignSceneImageIds(session), [session]);
  const [showPrompt, setShowPrompt] = useState(false);
  const imageMenu = useRef<HTMLDetailsElement>(null);
  const imageMenuButton = useRef<HTMLElement>(null);

  function closeImageMenu() {
    imageMenuButton.current?.focus();
    if (imageMenu.current) imageMenu.current.open = false;
  }

  const speechActive = speech?.status === "playing" || speech?.status === "paused";
  const speechLabel = voiceLabel(speech);

  const diceCard = message.diceCheck ? <div className="dice-chip mb-3 flex max-w-2xl items-center gap-2.5 rounded-xl border border-stone-700/80 bg-stone-900/50 px-3 py-2 text-xs" aria-label="Dice check result">
    <Dices size={15} aria-hidden="true" className={message.diceCheck.outcome === "criticalSuccess" ? "text-emerald-300" : message.diceCheck.outcome === "criticalFailure" ? "text-red-400" : "text-amber-300"} />
    {message.diceCheck.visibility === "secret"
      ? <span className="text-stone-400">A hidden evaluation was made — <span className="text-stone-300">{message.diceCheck.actionSummary}</span></span>
      : <span className="flex flex-wrap items-center gap-x-2 text-stone-300">
          <span className="font-medium">{message.diceCheck.actionSummary}</span>
          <span className="tabular-nums text-stone-400">
            {formatRollForDisplay(message.diceCheck.plan, message.diceCheck.roll)}
          </span>
          <span className={`font-semibold capitalize ${message.diceCheck.outcome === "criticalSuccess" ? "text-emerald-300" : message.diceCheck.outcome === "success" ? "text-emerald-400/90" : message.diceCheck.outcome === "mixed" ? "text-amber-300" : "text-red-300"}`}>
            {message.diceCheck.outcome?.replace(/([A-Z])/g, " $1").trim()}
          </span>
        </span>}
  </div> : null;

  return (
    <article data-outcome={message.diceCheck?.visibility === "secret" ? undefined : message.diceCheck?.outcome} className={image ? "min-w-0 max-w-[76rem]" : "min-w-0 max-w-5xl"}>
      {diceCard}
      <div className={image ? "flex flex-col md:flow-root" : "flex max-w-2xl flex-col"}>
        {image && <figure className="order-last mt-4 w-fit max-w-full md:float-right md:mb-5 md:ml-8 md:mt-0 md:max-w-[44%]">
          <div className="relative w-fit max-w-full">
            <ZoomableSceneImage src={image} alt="Illustration of the current scene" currentImageId={message.sceneImageId}
              galleryImageIds={sceneImageGallery} />
            <details ref={imageMenu} className="absolute right-2 top-2 z-10"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
              }} onKeyDown={(event) => {
                if (event.key === "Escape" && event.currentTarget.open) {
                  event.preventDefault();
                  closeImageMenu();
                }
              }}>
              <summary ref={imageMenuButton} aria-label="Scene image options"
                className="flex cursor-pointer list-none items-center rounded-lg border border-white/15 bg-zinc-950/65 p-1.5 text-zinc-200 backdrop-blur-sm hover:bg-zinc-950/90 [&::-webkit-details-marker]:hidden">
                <MoreHorizontal size={18} aria-hidden="true" />
              </summary>
              <div className="absolute right-0 top-full mt-1.5 grid min-w-44 rounded-lg border border-stone-700 bg-stone-950 p-1 text-sm shadow-xl">
                <button type="button" className="rounded-md px-2.5 py-2 text-left hover:bg-stone-800 disabled:opacity-50" disabled={painting || locked}
                  onClick={() => { closeImageMenu(); onPaint(); }}>Repaint scene</button>
                {message.scenePrompt && <button type="button" className="rounded-md px-2.5 py-2 text-left hover:bg-stone-800"
                  onClick={() => { closeImageMenu(); setShowPrompt(!showPrompt); }}>
                  {showPrompt ? "Hide visual prompt" : "View visual prompt"}
                </button>}
              </div>
            </details>
          </div>
        </figure>}
        <Prose text={message.prose} inlineThoughts={message.inlineThoughts} gmMode={gmMode} messageId={message.id}
          onDeepen={onDeepen ? (id, thoughtId) => onDeepen(message, thoughtId) : undefined}
          onReveal={onReveal ? (id, thoughtId) => onReveal(message, thoughtId) : undefined}
          match={match} characters={characters} onCharacter={onCharacter} />
      </div>
      <div className="mt-3 flex max-w-2xl flex-wrap items-start gap-x-4 gap-y-2 text-xs text-stone-400">
        {painting ? <span role="status" className="subtle-button"><LoaderCircle className="motion-safe:animate-spin" size={14} /> Painting scene…</span>
          : !image && <button className="subtle-button" type="button" onClick={onPaint} disabled={locked}>
            <ImagePlus size={14} aria-hidden="true" /> Paint scene
          </button>}
        {!speechActive && <button className="subtle-button text-amber-100!" type="button" onClick={onListen} aria-pressed={speech?.status === "playing"}>
          {speech?.status === "generating" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" />
            : <Volume2 size={14} aria-hidden="true" />}
          {speechLabel}
        </button>}
        {speech?.status === "failed" && speech.error && <span role="status" className="text-stone-300">{speech.error}</span>}
        {imageError && <span role="status" className="text-stone-300">{imageError}</span>}
        {onEdit && <button className="subtle-button text-amber-300!" type="button" onClick={onEdit} disabled={locked}>
          <Pencil size={14} aria-hidden="true" /> Edit turn
        </button>}
        {onRegenerate && <button className="subtle-button text-amber-300!" type="button" onClick={onRegenerate} disabled={locked} title="Re-narrate this turn with the same dice outcome — the words change, the mechanics do not">
          <RefreshCw size={14} aria-hidden="true" /> Regenerate
        </button>}
        {message.variants && message.canonIndex !== undefined && onNavigateVariant && <span className="flex items-center gap-0.5 text-xs text-stone-400" role="group" aria-label="Narration variants">
          <button type="button" className="grid size-6 place-items-center rounded-md text-stone-400 transition hover:bg-stone-800 hover:text-amber-100 disabled:opacity-30"
            disabled={locked || message.canonIndex === 0} aria-label="Previous narration variant"
            onClick={() => onNavigateVariant(message.canonIndex! - 1)}><ChevronLeft size={14} aria-hidden="true" /></button>
          <span className="tabular-nums" aria-live="polite">{message.canonIndex + 1} / {message.variants.length}</span>
          <button type="button" className="grid size-6 place-items-center rounded-md text-stone-400 transition hover:bg-stone-800 hover:text-amber-100 disabled:opacity-30"
            disabled={locked || message.canonIndex === message.variants.length - 1} aria-label="Next narration variant"
            onClick={() => onNavigateVariant(message.canonIndex! + 1)}><ChevronRight size={14} aria-hidden="true" /></button>
        </span>}
      </div>
      {speech && speechActive && typeof speech.duration === "number" && <div className="mt-3 max-w-2xl rounded-xl border border-stone-800 bg-zinc-950/55 px-3 py-2 text-xs text-stone-400">
        <div className="flex items-center gap-2.5">
          <span className="w-8 shrink-0 text-right tabular-nums">{formatPlaybackTime(speech.position)}</span>
          <input type="range" aria-label="Narration position" className="playback-range min-w-0 flex-1" min={0} max={speech.duration} step={0.1}
            value={speech.position ?? 0} onChange={(event) => speechControls.seek(Number(event.target.value))}
            style={{ "--progress": `${Math.min(100, ((speech.position ?? 0) / speech.duration) * 100)}%` } as CSSProperties} />
          <span className="w-8 shrink-0 tabular-nums">{formatPlaybackTime(speech.duration)}</span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2 border-t border-stone-800/60 pt-1.5">
          <div className="flex items-center gap-1">
            <button type="button" className="flex h-7 items-center gap-0.5 rounded-lg px-1.5 text-stone-300 transition hover:bg-stone-800 hover:text-amber-100" aria-label="Rewind 10 seconds" onClick={() => speechControls.skip(-10)}>
              <Rewind size={14} aria-hidden="true" /><span className="text-[10px] font-semibold">10</span>
            </button>
            <button type="button" className="grid size-8 place-items-center rounded-full bg-amber-200 text-stone-950 transition hover:bg-amber-100" aria-label={speech.status === "playing" ? "Pause narration" : "Resume narration"} onClick={onListen}>
              {speech.status === "playing" ? <Pause size={15} aria-hidden="true" /> : <Play size={15} className="ml-0.5" aria-hidden="true" />}
            </button>
            <button type="button" className="flex h-7 items-center gap-0.5 rounded-lg px-1.5 text-stone-300 transition hover:bg-stone-800 hover:text-amber-100" aria-label="Fast forward 10 seconds" onClick={() => speechControls.skip(10)}>
              <FastForward size={14} aria-hidden="true" /><span className="text-[10px] font-semibold">10</span>
            </button>
          </div>
          <label className="flex items-center gap-1.5 text-stone-500">
            <span>Speed</span>
            <span className="relative">
              <select aria-label="Narration speed" className="h-7 appearance-none rounded-lg border border-stone-800 bg-transparent pl-2 pr-6 text-xs text-stone-200 outline-none transition hover:border-stone-600 focus-visible:border-amber-300/60" value={String(speech.playbackRate ?? 1)}
                onChange={(event) => speechControls.setRate(Number(event.target.value))}>
                {[0.75, 1, 1.25, 1.5, 2].map((rate) => <option key={rate} value={rate}>{rate}×</option>)}
              </select>
              <ChevronDown size={12} className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-stone-500" aria-hidden="true" />
            </span>
          </label>
        </div>
      </div>}
      {showPrompt && message.scenePrompt && <VisualPromptDialog prompt={message.scenePrompt}
        onClose={() => {
          setShowPrompt(false);
          imageMenuButton.current?.focus({ preventScroll: true });
        }} />}
      <TurnChanges session={session} message={message} onOpen={onJournal} />
      <div className="mt-4"><TurnDetails tick={message.gmTick} session={session} message={message} showRaw={gmMode}
        onDeepenThought={onDeepen ? (_id, thoughtId) => onDeepen(message, thoughtId) : undefined}
        onRevealThought={onReveal ? (_id, thoughtId) => onReveal(message, thoughtId) : undefined} /></div>
    </article>
  );
}


type JournalTarget = { characterId?: string; tab?: "Characters" | "World" | "Chapters"; focusInventory?: boolean };

type MessageActions = {
  paint: (message: ChatMessage) => void;
  listen: (message: ChatMessage) => void;
  deepen: (message: ChatMessage, thoughtId: string) => Promise<string | null>;
  reveal: (message: ChatMessage, thoughtId: string) => Promise<string | null>;
  regenerate: (message: ChatMessage) => void;
  navigateVariant: (message: ChatMessage, index: number) => void;
  edit: (id: string) => void;
  editInput: (id: string) => void;
  journal: (target: JournalTarget) => void;
  speech: Parameters<typeof GmMessage>[0]["speechControls"];
};

const CommittedMessage = memo(function CommittedMessage({
  message, session, painting, locked, gmMode, speech, canEditTurn, canEditInput, actions, links,
}: {
  message: ChatMessage;
  session: GameSession;
  painting?: "pending" | "failed";
  locked: boolean;
  gmMode: boolean;
  speech?: NarrationPlayback;
  canEditTurn: boolean;
  canEditInput: boolean;
  actions: MessageActions;
  links: CharacterLinks;
}) {
  const playerName = session.characterFacts.find(({ isPlayer }) => isPlayer)?.name ?? "You";
  if (message.role !== "gm") return <div className={message.dialogue ? "player-line max-w-2xl !py-2.5 border-emerald-900/30!" : "player-line max-w-2xl"}>
    <p className="eyebrow">{message.role === "player" ? playerName : "Story note"}</p>
    {message.dialogue
      ? <div className="mt-2 break-words"><DialogueProse text={message.prose} {...links} /></div>
      : <p className="mt-2 whitespace-pre-wrap break-words">{message.prose}</p>}
    {gmMode && message.role === "player" && message.typedInput && <p className="mt-2 border-t border-stone-700/60 pt-1.5 text-xs text-stone-500">Typed: <span className="whitespace-pre-wrap">{message.typedInput}</span></p>}
    {canEditInput && <button type="button" className="subtle-button mt-1.5 text-xs text-amber-300!" disabled={locked}
      onClick={() => actions.editInput(message.id)}><Pencil size={12} aria-hidden="true" /> Edit input</button>}
  </div>;

  if (message.dialogue) return <div className={message.blockId ? "max-w-2xl px-1" : "max-w-2xl rounded-xl border border-emerald-900/40 bg-emerald-950/15 px-4 py-2.5"} data-dialogue>
    <div className="text-[0.95rem] leading-relaxed whitespace-pre-wrap break-words"><DialogueProse text={message.prose} {...links}
      inlineThoughts={message.inlineThoughts} gmMode={gmMode} messageId={message.id}
      onDeepen={(id, thoughtId) => actions.deepen(message, thoughtId)}
      onReveal={(id, thoughtId) => actions.reveal(message, thoughtId)} /></div>
    {message.diceCheck && <div className="mt-1.5 flex items-center gap-2 text-xs text-stone-400"><Dices size={12} aria-hidden="true" className="text-amber-300/80" />
      {message.diceCheck.visibility === "secret"
        ? <span>A hidden evaluation was made</span>
        : <span>{message.diceCheck.actionSummary} — {formatRollForDisplay(message.diceCheck.plan, message.diceCheck.roll)}: <span className="capitalize">{message.diceCheck.outcome?.replace(/([A-Z])/g, " $1").trim()}</span></span>}
    </div>}
    <ReplyVoiceButton speech={speech} onListen={() => actions.listen(message)} />
    <TurnChanges session={session} message={message} onOpen={actions.journal} />
    <TurnDetails session={session} message={message} showRaw={gmMode}
      onDeepenThought={(_id, thoughtId) => actions.deepen(message, thoughtId)}
      onRevealThought={(_id, thoughtId) => actions.reveal(message, thoughtId)} />
  </div>;

  const canRegenerate = gmMode && !message.closingBeat && canEditTurn;
  return <GmMessage message={message} session={session} painting={painting === "pending"} locked={locked} gmMode={gmMode} {...links}
    imageError={painting === "failed" ? "Scene art unavailable. You can try painting again." : undefined}
    speech={speech} speechControls={actions.speech} onJournal={actions.journal}
    onListen={() => actions.listen(message)} onDeepen={actions.deepen} onReveal={actions.reveal}
    onEdit={canRegenerate ? () => actions.edit(message.id) : undefined}
    onRegenerate={canRegenerate ? () => actions.regenerate(message) : undefined}
    onNavigateVariant={canEditTurn ? (index) => actions.navigateVariant(message, index) : undefined}
    onPaint={() => actions.paint(message)} />;
});

function SceneBackdrop({ imageId }: { imageId?: string }) {
  const image = useStoredImage(imageId);
  return <div className="scene-backdrop" aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element -- scene art is a local data URL */}
    {image && <img key={imageId} src={image} alt="" className="scene-backdrop-art" />}
    <Embers />
  </div>;
}

function VisualPromptDialog({ prompt, onClose }: { prompt: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-2xl overflow-visible!" aria-labelledby="visual-prompt-title" onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}>
      <div className="flex max-h-[calc(100dvh-1.75rem)] flex-col overflow-hidden rounded-xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-800 px-4 py-3">
          <h3 id="visual-prompt-title" className="eyebrow">Visual prompt</h3>
          <button type="button" className="icon-button" aria-label="Close visual prompt" onClick={() => dialog.current?.close()} autoFocus>
            <X size={17} aria-hidden="true" />
          </button>
        </div>
        <p className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap px-4 py-4 text-sm leading-relaxed text-stone-300 [overflow-wrap:anywhere]">{prompt}</p>
      </div>
    </dialog>
  );
}

// Async campaign writes can outlive a route instance; their state must survive client-side remounts too.
type SharedOperation = "turn" | "chapter" | "import" | "setup" | null;
type SharedStream = { id: string; previousTurn: number; input: string; prose: string; progress: TurnProgressState } | null;
type PendingDiceRecall = {
  planId: string;
  input: string;
  session: GameSession;
  model: string;
  result: ReturnType<typeof startNarrationRecall>;
};

function diceRecallContext(session: GameSession) {
  return JSON.stringify({
    scene: session.currentSceneLabel,
    journal: session.ledger.journal,
    pressures: session.systemPressures ?? [],
    roster: session.characterFacts.map(({ id, name }) => [id, name]),
    transcript: session.activeMessages.slice(-4).map(({ role, rawText, prose }) => [role, rawText.slice(0, 500), prose]),
  });
}

const CONVERSATION_KEPT = "The conversation could not be saved to memory, so it is still open and nothing said was discarded.";
const MEMORY_LOST = "Your story is saved, but the GM may forget this turn. To fix that, regenerate the turn from GM Tools.";
/** An action written while the last turn finishes saving. The text itself stays in the action box until it plays. */
type QueuedAction = { sessionId: string; text: string; kind?: VectorKind | null; afterMessageId?: string } | null;
type CombinedSuggestion = SuggestionItem & { id: string };
type SuggestionDrag = {
  pointerId: number;
  pointerType: string;
  sourceIndex: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  targetIndex: number | null;
  active: boolean;
  dragged: boolean;
  cancelled: boolean;
  element: HTMLElement;
};

const queuedActionStore = createSharedStore<QueuedAction>(() => null);
const operationStore = createSharedStore<SharedOperation>(() => null);
const streamStore = createSharedStore<SharedStream>(() => null);
// Outlives the page, so visiting Privacy or Terms and coming back still offers Undo.
const deletedCampaignsStore = createSharedStore<Array<{ id: string; title: string }>>(() => []);

function useStreamTurn(sessionId: string | undefined) {
  const readStreamTurn = useCallback(() => {
    const stream = streamStore.read();
    return stream && stream.id === sessionId ? stream.previousTurn : null;
  }, [sessionId]);
  return useSyncExternalStore(streamStore.subscribe, readStreamTurn, readStreamTurn);
}

function beginTurnStream(session: GameSession, input: string, initialPhase: TurnProgressPhase = "reading") {
  streamStore.write({
    id: session.id,
    previousTurn: session.turnCount,
    input,
    prose: "",
    progress: createTurnProgress(initialPhase),
  });
}

function advanceStreamPhase(phase: TurnProgressPhase) {
  const current = streamStore.read();
  if (!current) return;
  streamStore.write({ ...current, progress: advanceTurnProgress(current.progress, phase) });
}

function publishStreamProse(prose: string) {
  const current = streamStore.read();
  if (current && current.prose !== prose) streamStore.write({ ...current, prose });
}

/** A failed background step is being tried again. The player only needs to know the turn takes longer. */
function markStreamSlow() {
  const current = streamStore.read();
  if (current && !current.progress.slow) streamStore.write({ ...current, progress: { ...current.progress, slow: true } });
}

function TurnProgressLine({ progress }: { progress: TurnProgressState }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);

  return <div className="turn-enter flex w-fit max-w-full items-center gap-2 py-1 text-sm text-stone-400">
    <LoaderCircle className="shrink-0 text-amber-200 motion-safe:animate-spin" size={15} aria-hidden="true" />
    <p role="status" aria-live="polite" className="min-w-0">{TURN_PROGRESS_LABELS[progress.phase]}{progress.slow && progress.phase !== "busy" && ". This turn is taking a little longer."}</p>
    <span aria-hidden="true" className="shrink-0 text-xs tabular-nums text-stone-500">{formatProgressDuration(now - progress.startedAt)}</span>
  </div>;
}

function LiveTurn({ session, busy, links, ui, notice, onConfirm, onCancel, onScroll }: {
  session: GameSession;
  busy: boolean;
  links: CharacterLinks;
  ui: UiConfig;
  notice: string;
  onConfirm: () => void;
  onCancel: () => void;
  onScroll: () => void;
}) {
  const readStream = useCallback(() => {
    const current = streamStore.read();
    return current?.id === session.id ? current : null;
  }, [session.id]);
  const stream = useSyncExternalStore(streamStore.subscribe, readStream, readStream);
  const showDraft = stream?.previousTurn === session.turnCount;
  const playerName = session.characterFacts.find(({ isPlayer }) => isPlayer)?.name ?? "You";
  useEffect(onScroll, [onScroll, stream?.prose, stream?.input, stream?.progress.phase]);

  return <>
    {session.activeDialogue && session.pendingDiceCheck && <DiceCheckDialog session={session} streaming={Boolean(stream?.prose)} ui={ui}
      busy={busy} compact failure={notice} onConfirm={onConfirm} onCancel={onCancel} />}
    {(stream || busy) && <>
      {showDraft && stream?.input && <div className="player-line turn-enter max-w-2xl"><p className="eyebrow">{playerName}</p><p className="mt-2 whitespace-pre-wrap break-words">{stream.input}</p></div>}
      {showDraft && stream?.prose && <div className="prose-stream max-w-2xl">{session.activeDialogue ? <DialogueProse text={stream.prose} {...links} /> : <Prose text={stream.prose} {...links} />}</div>}
      {stream
        ? <TurnProgressLine progress={stream.progress} />
        : <p className="subtle-button" role="status"><LoaderCircle className="motion-safe:animate-spin" size={14} /> Updating…</p>}
    </>}
  </>;
}

const sharedOperationState = {
  paintClaims: { current: new Set<string>() },
  portraitClaims: { current: new Set<string>() },
  gmChatClaims: { current: new Set<string>() },
  musicClaims: { current: new Set<string>() },
};

function sharedOperationBusy(): boolean {
  return operationStore.read() !== null;
}

function campaignMutationBusy(): boolean {
  const campaigns = campaignStore.read();
  return sharedOperationBusy() || driveSyncBusyStore.read() || campaigns.loading || campaigns.unavailable;
}

export default function GameView() {
  const campaigns = useSyncExternalStore(campaignStore.subscribe, campaignStore.read, readServerCampaigns);
  const [settings, setSettings] = useState(readSettings);
  const settingsRef = useRef(settings);
  // a waiting action plays with the settings of that moment, not those of the turn it waited for
  const sendRef = useRef<((value: string, opening: boolean, id: string, decided?: { baked: string; shift: ConversationShift | null }, picked?: { kind: VectorKind | null }) => Promise<void>) | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [actionsOpen, setActionsOpenState] = useState(() => loadActionDeckOpen());
  const [suggestionsHeld, setSuggestionsHeld] = useState(false);
  const [combinedSuggestionState, setCombinedSuggestionState] = useState<{ messageId: string | null; vectorSignature: string; items: CombinedSuggestion[] }>({ messageId: null, vectorSignature: "", items: [] });
  const [combineHintVisible, setCombineHintVisible] = useState(() => !loadSuggestionCombineHintDismissed());
  const [suggestionDrag, setSuggestionDrag] = useState<SuggestionDrag | null>(null);
  const [combineModeSource, setCombineModeSourceState] = useState<number | null>(null);
  const setActionsOpen = useCallback((open: boolean) => {
    setActionsOpenState(open);
    saveActionDeckOpen(open);
  }, []);
  const [shiftPrompt, setShiftPrompt] = useState<{ sessionId: string; action: string; baked: string; shift: ConversationShift } | null>(null);
  const [leaveDialoguePromptId, setLeaveDialoguePromptId] = useState<string | null>(null);
  const [journal, setJournal] = useState<JournalTarget | null>(null);
  const [showGmChat, setShowGmChat] = useState(false);
  const [gmChatView, setGmChatView] = useState<"chat" | "character" | "costs">("chat");
  const turnaroundPendingKeys = useSyncExternalStore(subscribeTurnaroundGeneration, readTurnaroundGeneration, readTurnaroundGeneration);
  const [showFeedback, setShowFeedback] = useState(false);
  const { persona: activePersona, profile: playerProfile } = useActiveNarrator();
  const pendingNarratorNotices = playerProfile.recommendations.filter((recommendation) => recommendation.narratorId === activePersona.id && recommendation.status === "pending").length;
  const [gmModeId, setGmModeId] = useState<string | null>(null);
  const [editTurnId, setEditTurnId] = useState<string | null>(null);
  const [editInputMessageId, setEditInputMessageId] = useState<string | null>(null);
  const [renamingCampaign, setRenamingCampaign] = useState(false);
  const [input, setInput] = useState("");
  const [inputSessionId, setInputSessionId] = useState<string | null>(null);
  const [composerExpanded, setComposerExpanded] = useState(false);
  const composerCollapse = useRef<number | undefined>(undefined);
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const deletedCampaigns = useSyncExternalStore(deletedCampaignsStore.subscribe, deletedCampaignsStore.read, deletedCampaignsStore.read);
  const [setupDraft, setSetupDraft] = useState<SetupDraft | null>();
  const [notice, setNotice] = useState("");
  const operation = useSyncExternalStore(operationStore.subscribe, operationStore.read, operationStore.read);
  const [download, setDownload] = useState<"saving" | "saved" | null>(null);
  const queuedAction = useSyncExternalStore(queuedActionStore.subscribe, queuedActionStore.read, queuedActionStore.read);
  const [painting, setPainting] = useState<Record<string, "pending" | "failed">>({});
  const [showMusic, setShowMusic] = useState(false);
  const driveSyncing = useSyncExternalStore(driveSyncBusyStore.subscribe, driveSyncBusyStore.read, driveSyncBusyStore.read);
  const [musicStatus, setMusicStatus] = useState<{
    sessionId: string;
    generating: Partial<Record<MusicMood, boolean>>;
    error: string;
  } | null>(null);
  const narrationSpeech = useNarrationSpeech();
  const coarsePointer = useCoarsePointer();
  const setupOpen = useRef(false);
  const pendingDiceRecall = useRef<PendingDiceRecall | null>(null);
  const recentConversationDeclines = useRef(new Map<string, Map<string, number>>());
  const turnAbortController = useRef<AbortController | null>(null);
  const thread = useRef<HTMLDivElement>(null);
  const suggestionStrip = useRef<HTMLDivElement>(null);
  const suggestionDragRef = useRef<SuggestionDrag | null>(null);
  const combineModeSourceRef = useRef<number | null>(null);
  const suggestionLongPress = useRef<number | undefined>(undefined);
  const suppressSuggestionClick = useRef(false);
  const combinedSuggestionCounter = useRef(0);
  const composerInput = useRef<HTMLTextAreaElement>(null);
  const topbarMenu = useRef<HTMLDetailsElement>(null);
  const [diceReveal, setDiceReveal] = useState<DiceReveal | null>(null);
  const atBottom = useRef(true);
  const suggestionsHeldRef = useRef(false);
  const turnFinishedRef = useRef(false);
  const userReturnedToBottomRef = useRef(false);
  const userScrollPending = useRef(false);
  const userScrollTimeout = useRef<number | undefined>(undefined);
  const streamWasActive = useRef(false);

  const setCombineModeSource = useCallback((sourceIndex: number | null) => {
    combineModeSourceRef.current = sourceIndex;
    setCombineModeSourceState(sourceIndex);
  }, []);

  const clearSuggestionDrag = useCallback(() => {
    const current = suggestionDragRef.current;
    suggestionDragRef.current = null;
    window.clearTimeout(suggestionLongPress.current);
    suggestionLongPress.current = undefined;
    if (current) {
      try {
        current.element.releasePointerCapture(current.pointerId);
      } catch {
        // Pointer capture may already have been released by the browser.
      }
    }
    setSuggestionDrag(null);
  }, []);

  const clearSuggestionInteraction = useCallback(() => {
    clearSuggestionDrag();
    setCombineModeSource(null);
  }, [clearSuggestionDrag, setCombineModeSource]);

  const cancelSuggestionDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = suggestionDragRef.current;
    if (!current || current.pointerId !== event.pointerId) return;
    current.cancelled = true;
    clearSuggestionInteraction();
  }, [clearSuggestionInteraction]);

  useEffect(() => {
    const preventNativeScrollDuringSuggestionDrag = (event: TouchEvent) => {
      if (suggestionDragRef.current?.pointerType === "touch" && suggestionDragRef.current.active) event.preventDefault();
    };
    window.addEventListener("touchmove", preventNativeScrollDuringSuggestionDrag, { passive: false });
    return () => window.removeEventListener("touchmove", preventNativeScrollDuringSuggestionDrag);
  }, []);

  useEffect(() => {
    const clear = () => clearSuggestionInteraction();
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", clear);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", clear);
    };
  }, [clearSuggestionInteraction]);

  useEffect(() => {
    if (combineModeSource === null) return;
    const cancelOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      clearSuggestionInteraction();
    };
    window.addEventListener("keydown", cancelOnEscape);
    return () => window.removeEventListener("keydown", cancelOnEscape);
  }, [combineModeSource, clearSuggestionInteraction]);

  const session = campaigns.sessions.find(({ id }) => id === campaigns.activeId) ?? null;
  const sessionId = session?.id;
  const latestGmMessage = session?.activeMessages.findLast(({ role }) => role === "gm");
  const startingRelationshipLoadKey = session ? JSON.stringify([
    session.id, session.startingRelationshipsDone,
    latestGmMessage && [
      latestGmMessage.id, latestGmMessage.turnNumber, latestGmMessage.createdAt,
      latestGmMessage.rawText, latestGmMessage.canonIndex, latestGmMessage.closingBeat, latestGmMessage.dialogue,
    ],
    session.characterFacts.filter(({ isPlayer }) => !isPlayer).map(({ id, name, role }) => [id, name, role]),
  ]) : "";
  const startingRelationshipLoadAttempts = useRef(new Set<string>());
  const arrivalRelationshipLoadAttempts = useRef(new Set<string>());
  const streamTurn = useStreamTurn(sessionId);
  const activeStream = streamTurn !== null;
  const streamDraftVisible = activeStream && streamTurn === session?.turnCount;
  if (inputSessionId !== (session?.id ?? null)) {
    setInputSessionId(session?.id ?? null);
    // Until its turn is saved, the draft is only a backup of the action already being played.
    const playing = operation === "turn" && streamDraftVisible;
    setInput(session && !playing ? loadActionDraft(session.id) : "");
    setAwayFromLatest(false);
  }
  const characters = session?.characterFacts ?? emptyCharacters;
  const onCharacter = useCallback((characterId: string) => setJournal({ characterId }), []);
  const activeMessages = session?.activeMessages;
  const storyBlocks = session?.storyBlocks;
  const { characterLinks, segments, danger } = useTranscriptPresentation(activeMessages, storyBlocks, characters, onCharacter);
  // closing beats and dialogue exchanges are not narration turns: vectors and turn editing
  // belong to the last real narration — editing it rewinds past everything that followed
  const latestGm = session?.activeMessages.findLast(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
  const baseSuggestionPairs = singleActionVectorPairs((latestGmMessage?.vectors ?? []).map((vector, index) => ({
    vector,
    kind: latestGmMessage?.vectorKinds?.[index] ?? null,
  })));
  const sourceVectorSignature = (latestGmMessage?.vectors ?? []).join("\n");
  const combinedSuggestions = combinedSuggestionsForSource(
    combinedSuggestionState, latestGmMessage?.id ?? null, sourceVectorSignature,
  );
  useEffect(() => {
    const messageId = latestGmMessage?.id ?? null;
    clearSuggestionInteraction();
    setCombinedSuggestionState((current) => current.messageId === messageId && current.vectorSignature === sourceVectorSignature
      ? current
      : { messageId, vectorSignature: sourceVectorSignature, items: [] });
  }, [latestGmMessage?.id, sourceVectorSignature, clearSuggestionInteraction]);
  const suggestionPairs = [...baseSuggestionPairs, ...combinedSuggestions.map(({ text, kind }) => ({ vector: text, kind }))];
  const suggestions = suggestionPairs.map(({ vector }) => vector);
  const suggestionKinds = suggestionPairs.map(({ kind }) => kind);
  const editableLatestGm = Boolean(session && !turnRollbackBlockReason(session));
  const gmMode = Boolean(session && gmModeId === session.id);
  const illustrated = session?.activeMessages.some(({ sceneImageId }) => Boolean(sceneImageId));
  const activeMusicStatus = session && musicStatus?.sessionId === session.id ? musicStatus : null;

  useEffect(() => {
    installErrorLog();
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => () => {
    turnAbortController.current?.abort();
    suggestionsHeldRef.current = false;
    window.clearTimeout(suggestionLongPress.current);
  }, [sessionId]);
  useEffect(() => {
    setSuggestionsHeld(false);
    setCombinedSuggestionState({ messageId: null, vectorSignature: "", items: [] });
    clearSuggestionInteraction();
    turnFinishedRef.current = false;
    userReturnedToBottomRef.current = false;
  }, [sessionId, clearSuggestionInteraction]);

  const scrollIfFollowing = useCallback(() => {
    const element = thread.current;
    if (element && atBottom.current) element.scrollTop = element.scrollHeight;
  }, []);
  useEffect(scrollIfFollowing, [scrollIfFollowing, activeMessages, sessionId]);
  useEffect(() => {
    if (activeStream) {
      streamWasActive.current = true;
      return;
    }
    if (!streamWasActive.current) return;
    streamWasActive.current = false;
    finishSuggestionHold();
  }, [activeStream]);

  useEffect(() => {
    if (download !== "saved") return;
    const timeout = window.setTimeout(() => setDownload(null), 2400);
    return () => window.clearTimeout(timeout);
  }, [download]);

  useEffect(() => {
    const element = composerInput.current;
    if (!element) return;
    element.style.height = "auto";
    const maxHeight = Math.max(88, Math.min(176, window.innerHeight * 0.24));
    element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
    // keep the newest lines in view when the growing box takes their space
    if (atBottom.current && thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [input, session?.id, composerExpanded]);

  useWakeLock(operation === "turn" || narrationSpeech.playback?.status === "playing");
  useTurnReadyTitle(operation === "turn", session?.title ?? "LiteDnD", session?.pendingDiceCheck ? "A dice check is waiting" : "Your story is waiting");

  const atMenu = !session && !showSetup;
  useEffect(() => {
    if (!atMenu) return;
    let cancelled = false;
    void loadSetupDraft().then((draft) => {
      if (!cancelled) setSetupDraft(draft);
    }).catch((error) => {
      console.error("The unfinished story could not be read", error);
      if (!cancelled) setSetupDraft(null);
    });
    return () => {
      cancelled = true;
      setSetupDraft(undefined);
    };
  }, [atMenu]);

  useEffect(() => () => {
    queuedActionStore.write(null);
    turnAbortController.current?.abort();
    window.clearTimeout(userScrollTimeout.current);
  }, []);

  function releaseSuggestionHold() {
    suggestionsHeldRef.current = false;
    setSuggestionsHeld(false);
  }

  function finishSuggestionHold() {
    turnFinishedRef.current = true;
    const element = thread.current;
    const isScrollable = Boolean(element && element.scrollHeight > element.clientHeight + 1);
    if (shouldReleaseSuggestionHold(true, isScrollable, userReturnedToBottomRef.current)) releaseSuggestionHold();
  }

  function startTurnStream(sessionToStream: GameSession, action: string, phase: TurnProgressPhase) {
    suggestionsHeldRef.current = true;
    turnFinishedRef.current = false;
    userReturnedToBottomRef.current = false;
    userScrollPending.current = false;
    setSuggestionsHeld(true);
    setCombinedSuggestionState({ messageId: null, vectorSignature: "", items: [] });
    beginTurnStream(sessionToStream, action, phase);
  }

  function noteUserThreadScroll() {
    if (!suggestionsHeldRef.current) return;
    userScrollPending.current = true;
    window.clearTimeout(userScrollTimeout.current);
    userScrollTimeout.current = window.setTimeout(() => { userScrollPending.current = false; }, 150);
  }

  function updateInput(text: string, sessionId = session?.id) {
    queuedActionStore.write(null);
    setInput(text);
    if (sessionId) saveActionDraft(sessionId, text);
  }

  function editSuggestion(suggestion: string) {
    const element = composerInput.current;
    if (!element) return;
    const typed = input.trim();
    const replaces = !typed || suggestions.some((vector) => stripStoryMarkup(vector) === typed);
    updateInput(replaces ? suggestion : `${input.trimEnd()}\n${suggestion}`);
    element.focus();
    requestAnimationFrame(() => {
      element.setSelectionRange(element.value.length, element.value.length);
      element.scrollTop = element.scrollHeight;
    });
  }

  function suggestionAtPoint(x: number, y: number): number | null {
    const target = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-suggestion-index]");
    const index = target?.dataset.suggestionIndex;
    return index === undefined ? null : Number(index);
  }

  function combineSuggestionIndices(sourceIndex: number, targetIndex: number) {
    const messageId = latestGmMessage?.id;
    if (!messageId || sourceIndex === targetIndex) return;
    const vectorSignature = (latestGmMessage?.vectors ?? []).join("\n");
    const combined = combineSuggestions(
      { text: stripStoryMarkup(suggestions[sourceIndex] ?? ""), kind: suggestionKinds[sourceIndex] ?? null },
      { text: stripStoryMarkup(suggestions[targetIndex] ?? ""), kind: suggestionKinds[targetIndex] ?? null },
      session?.playerProperties?.name ?? session?.characterFacts.find(({ isPlayer }) => isPlayer)?.name ?? "",
    );
    combinedSuggestionCounter.current += 1;
    const item: CombinedSuggestion = { ...combined, id: `${messageId}-combined-${combinedSuggestionCounter.current}` };
    setCombinedSuggestionState((current) => ({
      messageId,
      vectorSignature,
      items: [...(current.messageId === messageId && current.vectorSignature === vectorSignature ? current.items : []), item].slice(-6),
    }));
    if (combineHintVisible) {
      setCombineHintVisible(false);
      saveSuggestionCombineHintDismissed(true);
    }
  }

  function removeCombinedSuggestion(id: string) {
    clearSuggestionInteraction();
    const messageId = latestGmMessage?.id;
    if (!messageId) return;
    const vectorSignature = (latestGmMessage?.vectors ?? []).join("\n");
    setCombinedSuggestionState((current) => current.messageId === messageId && current.vectorSignature === vectorSignature
      ? { ...current, items: current.items.filter((item) => item.id !== id) }
      : current);
  }

  function onSuggestionPointerDown(event: ReactPointerEvent<HTMLButtonElement>, sourceIndex: number) {
    if (event.button !== 0 || composerLocked || combineModeSourceRef.current !== null) return;
    const drag: SuggestionDrag = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      sourceIndex,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      targetIndex: null,
      active: false,
      dragged: false,
      cancelled: false,
      element: event.currentTarget,
    };
    suggestionDragRef.current = drag;
    setSuggestionDrag(drag);
    if (event.pointerType === "mouse") {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        drag.cancelled = true;
        clearSuggestionInteraction();
        return;
      }
    }
    if (event.pointerType === "touch") {
      suggestionLongPress.current = window.setTimeout(() => {
        const current = suggestionDragRef.current;
        if (!current || current.cancelled || current.pointerId !== event.pointerId) return;
        if (Math.hypot(current.x - current.startX, current.y - current.startY) > 8) {
          current.cancelled = true;
          clearSuggestionInteraction();
          return;
        }
        try {
          current.element.setPointerCapture(current.pointerId);
        } catch {
          current.cancelled = true;
          clearSuggestionInteraction();
          return;
        }
        current.active = true;
        setCombineModeSource(current.sourceIndex);
        try {
          navigator.vibrate?.(10);
        } catch {
          // Vibration is optional and may be denied by the browser.
        }
        setSuggestionDrag({ ...current });
      }, 350);
    }
  }

  function onSuggestionPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = suggestionDragRef.current;
    if (!current || current.cancelled || current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - current.startX, event.clientY - current.startY);
    if (!current.active && current.pointerType === "touch" && distance > 8) {
      suppressSuggestionClick.current = true;
      window.setTimeout(() => { suppressSuggestionClick.current = false; }, 0);
      current.cancelled = true;
      clearSuggestionInteraction();
      return;
    }
    if (!current.active && current.pointerType === "touch") {
      const next = { ...current, x: event.clientX, y: event.clientY };
      suggestionDragRef.current = next;
      setSuggestionDrag(next);
      return;
    }
    if (!current.active && current.pointerType !== "touch" && distance >= 6) {
      current.active = true;
      current.dragged = true;
    }
    if (!current.active) return;
    if (current.pointerType === "touch" && distance > 8) {
      current.dragged = true;
      setCombineModeSource(null);
    }
    window.clearTimeout(suggestionLongPress.current);
    const targetIndex = suggestionAtPoint(event.clientX, event.clientY);
    const next = { ...current, x: event.clientX, y: event.clientY, targetIndex };
    suggestionDragRef.current = next;
    setSuggestionDrag(next);
    const strip = suggestionStrip.current;
    if (strip) {
      const rect = strip.getBoundingClientRect();
      if (event.clientX < rect.left + 40) strip.scrollLeft -= 14;
      else if (event.clientX > rect.right - 40) strip.scrollLeft += 14;
    }
  }

  function onSuggestionPointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    const current = suggestionDragRef.current;
    if (!current || current.cancelled || current.pointerId !== event.pointerId) return;
    if (current.active && current.dragged) {
      const targetIndex = suggestionAtPoint(event.clientX, event.clientY);
      if (targetIndex !== null && targetIndex !== current.sourceIndex) combineSuggestionIndices(current.sourceIndex, targetIndex);
      setCombineModeSource(null);
      suppressSuggestionClick.current = true;
      window.setTimeout(() => { suppressSuggestionClick.current = false; }, 0);
      event.preventDefault();
    } else if (current.active && current.pointerType === "touch") {
      suppressSuggestionClick.current = true;
      window.setTimeout(() => { suppressSuggestionClick.current = false; }, 0);
      event.preventDefault();
    }
    clearSuggestionDrag();
  }

  function queueAction(value: string, kind?: VectorKind | null) {
    const text = value.trim();
    if (!session || !text) return;
    updateInput(text);
    queuedActionStore.write({ sessionId: session.id, text, kind, afterMessageId: session.activeMessages.at(-1)?.id });
  }

  /** Plays the waiting action, unless the story moved on in a way the player has not answered yet. */
  function playQueuedAction(id: string, settled: boolean) {
    const waiting = queuedActionStore.read();
    if (waiting?.sessionId !== id) return;
    queuedActionStore.write(null);
    const target = read(id);
    if (!settled || !target || campaignStore.read().activeId !== id) return;
    if (target.pendingCompression || target.activeMessages.at(-1)?.id !== waiting.afterMessageId) {
      setNotice("The story moved on first. Your action is still in the box below.");
      return;
    }
    void sendRef.current?.(waiting.text, false, id, undefined, queuedPickKind(waiting.kind));
  }

  function jumpToLatest() {
    const element = thread.current;
    if (!element) return;
    const smooth = !activeStream && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.focus({ preventScroll: true });
    element.scrollTo({ top: element.scrollHeight, behavior: smooth ? "smooth" : "instant" });
    if (suggestionsHeldRef.current) {
      if (turnFinishedRef.current) releaseSuggestionHold();
      else userReturnedToBottomRef.current = true;
    }
  }

  function showError(message: string) {
    setNotice(message);
  }

  function reportPersistenceError(error: unknown) {
    console.error("Campaign change could not be saved", error);
    showError("The campaign change could not be saved in this browser.");
  }

  function trackCampaignWrite(write: Promise<void>) {
    void write.catch((error) => {
      reportPersistenceError(error);
      void refreshCampaignsFromStorage();
    });
  }

  function writeSessionOptimistically(sessionToWrite: GameSession) {
    trackCampaignWrite(saveSession(sessionToWrite));
    const current = campaignStore.read();
    const exists = current.sessions.some(({ id }) => id === sessionToWrite.id);
    const sessions = exists
      ? current.sessions.map((saved) => saved.id === sessionToWrite.id ? sessionToWrite : saved)
      : [sessionToWrite, ...current.sessions];
    campaignStore.write({ ...current, sessions });
  }

  function applySyncedSessions(sessions: GameSession[]) {
    const activeId = campaignStore.read().activeId;
    const nextActiveId = activeId && sessions.some(({ id }) => id === activeId) ? activeId : null;
    if (nextActiveId !== activeId) saveActiveSessionId(null);
    const next = { ...campaignStore.read(), sessions, activeId: nextActiveId };
    campaignStore.write(next);
  }

  function saveSyncedApiKey(apiKey: string | null, updatedAt: string) {
    saveApiKey(apiKey, updatedAt);
    setSettings((current) => ({ ...current, apiKey: apiKey ?? "", unavailable: false }));
  }

  function driveSyncBlockReason(): string | null {
    if (driveSyncBusyStore.read()) return "Wait for the current Google Drive sync to finish.";
    if (sharedOperationBusy() || sharedOperationState.paintClaims.current.size || sharedOperationState.portraitClaims.current.size || sharedOperationState.gmChatClaims.current.size || sharedOperationState.musicClaims.current.size) {
      return "Wait for the current campaign updates to finish before syncing Google Drive.";
    }
    return null;
  }

  function clearArchivedPaintStatuses(messages: ChatMessage[]) {
    setPainting((state) => {
      const next = { ...state };
      for (const { id } of messages) delete next[id];
      return next;
    });
  }

  function selectSession(id: string | null) {
    turnAbortController.current?.abort();
    queuedActionStore.write(null);
    saveActiveSessionId(id);
    const next = { ...campaignStore.read(), activeId: id };
    campaignStore.write(next);
    atBottom.current = true;
    setupOpen.current = false;
    setShowSetup(false);
    setNotice("");
    setJournal(null);
    setShowGmChat(false);
    setGmModeId(null);
    setEditTurnId(null);
    setRenamingCampaign(false);
    narrationSpeech.stop();
    setShowMusic(false);
  }

  useEffect(() => {
    void ensureCampaignsLoaded();
    const unsubscribeCampaigns = subscribeCampaignChanges(() => {
      if (driveSyncBusyStore.read()) {
        refreshAfterDriveSync = true;
        return;
      }
      void refreshCampaignsFromStorage();
    });
    const unsubscribeDriveSync = driveSyncBusyStore.subscribe(() => {
      if (driveSyncBusyStore.read() || !refreshAfterDriveSync) return;
      refreshAfterDriveSync = false;
      void refreshCampaignsFromStorage();
    });
    return () => {
      unsubscribeCampaigns();
      unsubscribeDriveSync();
    };
  }, []);

  function read(id: string) {
    return campaignStore.read().sessions.find((saved) => saved.id === id) ?? null;
  }

  function update(id: string): SessionUpdate {
    return (transform, options) => {
      if (driveSyncBusyStore.read()) return null;
      const current = read(id);
      if (!current) return null;
      const value = transform(current);
      if (!value) return null;
      const anchorMessageId = value.activeMessages.at(-1)?.id;
      const declinedDiceChecks = value.declinedDiceChecks?.filter((entry) => entry.anchorMessageId === anchorMessageId);
      const normalized = declinedDiceChecks && declinedDiceChecks.length !== value.declinedDiceChecks?.length
        ? { ...value, declinedDiceChecks }
        : value;
      const next = options?.touchUpdatedAt === false ? normalized : {
        ...drainQueuedGenerationCosts(id, normalized), updatedAt: nextTimestampAfter(current.updatedAt),
      };
      writeSessionOptimistically(next);
      return next;
    };
  }

  const inferLoadedStartingRelationships = useEffectEvent(() => {
    if (campaigns.loading || campaigns.unavailable || driveSyncing || !session || !settings.apiKey) return;
    const stream = streamStore.read();
    const streamForSession = stream?.id === session.id ? stream : null;
    const operationForSession = operationStore.read() !== null && campaignStore.read().activeId === session.id;
    if (operationForSession || streamForSession?.progress.phase === "saving" || streamForSession) return;
    const latest = session.activeMessages.findLast(({ role }) => role === "gm");
    if (session.startingRelationshipsDone || latest?.turnNumber !== 1 || latest.closingBeat || latest.dialogue ||
      !session.characterFacts.some(({ isPlayer }) => !isPlayer) || startingRelationshipLoadAttempts.current.has(session.id)) return;
    startingRelationshipLoadAttempts.current.add(session.id);
    void inferStartingRelationshipsInBackground({
      session, apiKey: settings.apiKey, models: settings.models,
      read: () => read(session.id), update: update(session.id),
    });
  });
  const inferLoadedArrivalRelationships = useEffectEvent(() => {
    if (campaigns.loading || campaigns.unavailable || driveSyncing || !session || !settings.apiKey) return;
    const stream = streamStore.read();
    const streamForSession = stream?.id === session.id ? stream : null;
    const operationForSession = operationStore.read() !== null && campaignStore.read().activeId === session.id;
    if (operationForSession || streamForSession?.progress.phase === "saving" || streamForSession) return;
    if (arrivalRelationshipLoadAttempts.current.has(session.id)) return;
    arrivalRelationshipLoadAttempts.current.add(session.id);
    void inferArrivalRelationshipsInBackground({
      session, apiKey: settings.apiKey, models: settings.models,
      read: () => read(session.id), update: update(session.id),
    });
  });
  useEffect(() => {
    inferLoadedStartingRelationships();
    inferLoadedArrivalRelationships();
  }, [campaigns.loading, startingRelationshipLoadKey, settings.apiKey, settings.models, driveSyncing, operation, activeStream]);

  function generationCostReporter(sessionId: string, turnNumber?: number): GenerationCostReporter {
    return sessionGenerationCostReporter(sessionId, update(sessionId), turnNumber);
  }

  const flushBlockedGenerationCosts = useEffectEvent(() => {
    for (const sessionId of queuedGenerationCostSessionIds()) {
      flushQueuedGenerationCosts(sessionId, update(sessionId), Boolean(read(sessionId)));
    }
  });
  useEffect(() => {
    if (!driveSyncing) flushBlockedGenerationCosts();
  }, [driveSyncing]);

  function renameCampaignById(id: string, title: string) {
    const saved = update(id)((current) => ({ ...current, title }));
    if (!saved) showError("Wait for the current sync or campaign update before renaming.");
  }

  function renameCampaign(title: string) {
    if (session) renameCampaignById(session.id, title);
  }

  async function downloadSave() {
    if (!session || download === "saving") return;
    setDownload("saving");
    try {
      const bundle = await exportSessionBundle(session);
      const url = URL.createObjectURL(new Blob([bundle], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = (session.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "campaign") + ".litednd.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownload("saved");
    } catch {
      setDownload(null);
      showError("Could not download this campaign save.");
    }
  }

  async function restoreSave(file: File) {
    if (campaignMutationBusy()) throw new Error("Finish the current operation before importing.");
    operationStore.write("import");
    try {
      const restored = await importSessionBundle(await file.text());
      forgetDeletedCampaign(restored.id);
      try {
        updateDriveSyncState((current) => {
          const tombstones = { ...current.tombstones };
          delete tombstones[restored.id];
          return { ...current, tombstones };
        });
        clearSessionDeleted(restored.id);
      } catch {
        showError("The save was imported, but its cloud deletion marker could not be cleared.");
      }
      const sessions = await loadSessions();
      const next = {
        sessions,
        activeId: restored.id,
        unavailable: false,
        loading: false,
      };
      campaignStore.write(next);
      atBottom.current = true;
      setupOpen.current = false;
      setShowSetup(false);
      setJournal(null);
      setGmModeId(null);
      narrationSpeech.stop();
      setShowMusic(false);
      showError("");
    } finally {
      operationStore.write(null);
    }
  }

  async function saveInputEdit(playerMessage: ChatMessage, newTypedInput: string) {
    if (!latestGm || latestGm.turnNumber !== playerMessage.turnNumber) throw new Error("This is no longer the latest turn.");
    await regenerateGmTurn(latestGm, newTypedInput);
    setEditInputMessageId(null);
  }

  function navigateVariant(message: ChatMessage, canonIndex: number) {
    narrationSpeech.stop();
    if (!session || campaignMutationBusy()) return;
    const reason = turnRollbackBlockReason(read(session.id) ?? session, message.id);
    if (reason) {
      showError(reason);
      return;
    }
    // deterministic replay: rollback to the pre-turn snapshot and re-apply the target
    // variant's committed extraction — no model calls, instant and free
    const switched = update(session.id)((current) => switchTurnVariant({ session: current, messageId: message.id, canonIndex }));
    if (switched && message.turnNumber === 1 && settings.apiKey) {
      void inferStartingRelationshipsInBackground({
        session: switched, apiKey: settings.apiKey, models: settings.models,
        read: () => read(session.id), update: update(session.id),
      });
    }
  }

  async function regenerateGmTurn(message: ChatMessage, editedPlayerText?: string) {
    narrationSpeech.stop();
    if (!session || !gmMode || campaignMutationBusy()) {
      if (editedPlayerText !== undefined) throw new Error("This turn cannot be edited right now.");
      return;
    }
    if (!settings.apiKey) {
      if (editedPlayerText !== undefined) throw new Error("An API key is required to regenerate this turn.");
      setShowSettings(true);
      return;
    }
    const target = read(session.id) ?? session;
    const blockReason = turnRollbackBlockReason(target, message.id);
    if (blockReason) {
      if (editedPlayerText !== undefined) throw new Error(blockReason);
      showError(blockReason);
      return;
    }
    operationStore.write("turn");
    setNotice("");
    startTurnStream(target, "", editedPlayerText === undefined ? "remembering" : "reading");
    try {
      const scene = await regenerateTurn({
        session: target, messageId: message.id, editedPlayerText, apiKey: settings.apiKey, models: settings.models,
        autoCharacterPortraits: () => settingsRef.current.ui.autoCharacterPortraits,
        read: () => read(target.id), update: update(target.id),
        onProgress: advanceStreamPhase,
        onProse: publishStreamProse,
        onFactsError: (kind) => {
          if (kind === "extraction-failed") showError(MEMORY_LOST);
        },
        onRetry: markStreamSlow,
        onMessage: (regenerated, narratedSession) => {
          if (settingsRef.current.ui.autoNarrationSpeech) listen(regenerated, narratedSession);
        },
      });
      if (!scene || typeof scene === "string") {
        const reason = scene === "snapshot-unavailable"
            ? "This turn predates memory snapshots — regenerating it would duplicate its consequences, so it is not eligible."
            : turnRollbackBlockReason(read(target.id) ?? target, message.id) ?? "The turn could not be regenerated — it is no longer the latest narration.";
        if (editedPlayerText !== undefined) throw new Error(reason);
        showError(reason);
      } else if (scene.sceneChanged && settingsRef.current.ui.autoSceneImages) {
        void paint(scene.session, scene.message, true);
      }
    } catch (error) {
      if (editedPlayerText !== undefined) throw error;
      showError(`${describeTurnFailure(error)} The original narration is unchanged.`);
    } finally {
      operationStore.write(null);
      streamStore.write(null);
    }
  }

  async function saveTurnEdit(message: ChatMessage, draft: TurnDraft) {
    const prose = draft.prose.trim();
    const gmTick = draft.gmTick.trim();
    const vectors = draft.vectors.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const current = session ? read(session.id) : null;
    const currentTurn = current?.activeMessages.findLast(({ role, closingBeat, dialogue }) => role === "gm" && !closingBeat && !dialogue);
    const currentVectors = currentTurn?.vectors?.map((line) => line.trim()).filter(Boolean) ?? [];
    const kindsByVector = new Map((currentTurn?.vectors ?? []).map((vector, index) => [vector, currentTurn?.vectorKinds?.[index] ?? null]));
    const vectorKinds = vectors.map((vector) => kindsByVector.get(vector) ?? null);
    if (currentTurn?.id === message.id
      && prose === currentTurn.prose.trim()
      && gmTick === (currentTurn.gmTick ?? "").trim()
      && vectors.length === currentVectors.length
      && vectors.every((vector, index) => vector === currentVectors[index])) {
      setEditTurnId(null);
      return;
    }
    narrationSpeech.stop();
    if (!session || !gmMode || campaignMutationBusy() || !prose) throw new Error("This turn cannot be edited.");
    if (!settings.apiKey) throw new Error("An API key is required to rebuild campaign memory.");
    const target = session;
    const rawText = [
      gmTick && `<gm_tick>\n${gmTick}\n</gm_tick>`,
      prose,
      vectors.length && "---\nPOSSIBLE VECTORS:\n" + vectors.map((vector, index) =>
        `${index + 1}. ${vector}${vectorKinds[index] ? ` [${vectorKinds[index]}]` : ""}`).join("\n"),
    ].filter(Boolean).join("\n\n");
    operationStore.write("turn");
    try {
      const { rejected } = await rewriteEditedTurnMemory({
        apiKey: settings.apiKey, models: settings.models,
        read: () => read(target.id), update: update(target.id), messageId: message.id,
        replacement: { prose, rawText, gmTick: gmTick || undefined, vectors, vectorKinds },
      });
      if (rejected.length) {
        console.warn("Rejected invalid ledger operations while rebuilding memory", rejected);
      }
      setEditTurnId(null);
    } finally {
      operationStore.write(null);
    }
  }


  function removeGameTweaks(directives: string[]) {
    if (!session || !directives.length) return;
    update(session.id)((current) => {
      const narrationTweaks = current.narrationTweaks.filter((tweak) => !directives.includes(tweak));
      if (narrationTweaks.length === current.narrationTweaks.length) return null;
      return {
        ...current, narrationTweaks,
        gmChat: current.gmChat.map((message) => ({
          ...message,
          appliedTweak: message.appliedTweak && !directives.includes(message.appliedTweak) ? message.appliedTweak : undefined,
          appliedTweaks: message.appliedTweaks?.filter((tweak) => !directives.includes(tweak)),
        })),
      };
    });
  }

  async function sendGmQuestion(question: string, createdAt: number) {
    const target = session;
    if (!target || !settings.apiKey || campaignMutationBusy() || sharedOperationState.gmChatClaims.current.has(target.id)) throw new Error("GM Chat is unavailable.");
    sharedOperationState.gmChatClaims.current.add(target.id);
    const userMessage = { id: crypto.randomUUID(), role: "user" as const, text: question, createdAt };
    try {
      const narratorOptions = narratorPromptOptions();
      const { reply, permanentTweaks, playerPreferences } = await askGmChat({
        ...narratorOptions,
        session: target, question, apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking,
        onGenerationCost: generationCostReporter(target.id, target.turnCount),
      });
      if (playerPreferences.length) {
        const profile = loadPlayerProfile();
        const filed = fileChatPreferences(profile, narratorOptions.narrator.id, playerPreferences);
        if (filed !== profile) savePlayerProfile(filed);
      }
      const saved = update(target.id)((current) => {
        const appliedTweaks = permanentTweaks.filter((tweak) => !current.narrationTweaks.includes(tweak));
        return {
          ...current,
          gmChat: [...current.gmChat, userMessage, {
            id: crypto.randomUUID(), role: "gm", text: reply, createdAt: Date.now(),
            appliedTweaks: appliedTweaks.length ? appliedTweaks : undefined,
          }],
          narrationTweaks: [...current.narrationTweaks, ...appliedTweaks],
        };
      });
      if (!saved) throw new Error("Campaign no longer exists.");
    } finally {
      sharedOperationState.gmChatClaims.current.delete(target.id);
    }
  }

  function changeSession(id: string | null) {
    if (sharedOperationBusy()) return;
    try {
      selectSession(id);
    } catch {
      setJournal(null);
      showError("The current campaign could not be changed in this browser.");
    }
  }

  function newStory(resume: boolean) {
    if (campaignMutationBusy() || campaignStore.read().unavailable) return;
    try {
      if (!resume) discardSetupDraft();
      selectSession(null);
      setupOpen.current = true;
      setShowSetup(true);
    } catch {
      showError("The new story could not be opened in this browser.");
    }
  }

  function deleteWithUndo(id: string) {
    const target = read(id);
    if (target) deletedCampaignsStore.write([...deletedCampaignsStore.read().filter((deleted) => deleted.id !== id), { id, title: target.title }]);
  }

  function forgetDeletedCampaign(id: string) {
    deletedCampaignsStore.write(deletedCampaignsStore.read().filter((deleted) => deleted.id !== id));
  }

  function discardSetupDraft() {
    setSetupDraft(null);
    void clearSetupDraft().catch((error) => console.error("The unfinished story could not be removed", error));
  }

  function removeSession(id: string): boolean {
    if (campaignMutationBusy()) return false;
    const target = read(id);
    if (!target) return true;
    setJournal(null);
    try {
      retireSession(id, target.updatedAt);
      trackCampaignWrite(saveSessions([]));
      const current = campaignStore.read();
      campaignStore.write({ ...current, sessions: current.sessions.filter((saved) => saved.id !== id) });
      saveActionDraft(id, "");
    } catch {
      showError("The campaign could not be deleted.");
      return true;
    }
    clearArchivedPaintStatuses(target.activeMessages);
    try {
      updateDriveSyncState((current) => ({
        ...current,
        tombstones: { ...current.tombstones, [id]: nextTimestampAfter(target.updatedAt) },
      }));
    } catch {
      showError("The campaign was deleted locally, but its cloud deletion marker could not be saved.");
    }
    if (campaignStore.read().activeId === id) changeSession(null);
    void deleteSceneImages(ownedImageIds(target)).catch(() => {
      showError("The campaign was deleted, but this browser could not remove its saved images.");
    });
    void deleteAudioAssets(ownedAudioIds(target)).catch(() => {
      showError("The campaign was deleted, but this browser could not remove its saved music.");
    });
    return true;
  }

  function listen(message: ChatMessage, source: GameSession | null = session) {
    const voiceSession = source ?? session;
    if (!voiceSession) return;
    if (!settings.apiKey) {
      setShowSettings(true);
      return;
    }
    const player = voiceSession.characterFacts.find(({ isPlayer }) => isPlayer);
    const savedGender = voiceSession.playerProperties?.gender;
    const playerGender = savedGender === "Male" || savedGender === "Female" || savedGender === "None" ? savedGender : undefined;
    narrationSpeech.toggle({
      message,
      apiKey: settings.apiKey,
      mechanicsModel: settings.models.mechanicsModel,
      mechanicsThinking: settings.models.mechanicsThinking,
      ttsModel: settings.models.ttsModel,
      narratorVoice: resolveActiveNarrator().persona.ttsVoice || settings.models.narratorVoice,
      characterNames: voiceSession.characterFacts.map(({ name }) => name),
      playerName: voiceSession.playerProperties?.name || player?.name,
      playerGender,
      onGenerationCost: generationCostReporter(voiceSession.id, message.turnNumber),
    });
  }

  function speakReply(message: ChatMessage, source: GameSession) {
    if (settingsRef.current.ui.autoNarrationSpeech) listen(message, source);
  }

  function updateMusicStatus(sessionId: string, transform: (current: NonNullable<typeof musicStatus>) => NonNullable<typeof musicStatus>) {
    setMusicStatus((current) => transform(current?.sessionId === sessionId ? current : { sessionId, generating: {}, error: "" }));
  }

  async function generateWorldThemes() {
    const target = session;
    if (!target || driveSyncBusyStore.read()) return;
    if (!settings.apiKey) {
      setShowSettings(true);
      return;
    }
    if (sharedOperationState.musicClaims.current.has(target.id)) return;
    const missing = worldMusicMoods.filter((mood) => !(target.musicThemes ?? []).some((theme) => theme.mood === mood));
    if (!missing.length) return;
    sharedOperationState.musicClaims.current.add(target.id);
    updateMusicStatus(target.id, (current) => ({
      ...current,
      error: "",
      generating: Object.fromEntries(missing.map((mood) => [mood, true])),
    }));
    try {
      const results = await Promise.all(missing.map(async (mood) => {
        let assetId: string | null = null;
        try {
          const generated = await generateMusicTheme({
            apiKey: settings.apiKey, model: settings.models.musicModel, worldPrompt: target.worldPrompt, mood,
            onGenerationCost: generationCostReporter(target.id, target.turnCount),
          });
          assetId = crypto.randomUUID();
          const theme = { id: crypto.randomUUID(), mood, assetId, prompt: generated.prompt, createdAt: new Date().toISOString() };
          await saveAudioAsset(assetId, generated.dataUrl);
          let duplicate = false;
          const saved = update(target.id)((current) => {
            if ((current.musicThemes ?? []).some((existing) => existing.mood === mood)) {
              duplicate = true;
              return null;
            }
            return { ...current, musicThemes: [...(current.musicThemes ?? []), theme] };
          });
          if (!saved) await deleteAudioAssets([assetId]).catch(() => {});
          return duplicate || Boolean(saved);
        } catch {
          if (assetId) await deleteAudioAssets([assetId]).catch(() => {});
          return false;
        } finally {
          updateMusicStatus(target.id, (current) => ({
            ...current,
            generating: { ...current.generating, [mood]: false },
          }));
        }
      }));
      if (results.some((result) => !result)) {
        updateMusicStatus(target.id, (current) => ({
          ...current,
          error: "At least one theme could not be generated. Check the music model and API access, then retry.",
        }));
      }
    } finally {
      sharedOperationState.musicClaims.current.delete(target.id);
    }
  }

  function removeMissingMusicTheme(themeId: string) {
    if (!session) return;
    update(session.id)((current) => {
      const musicThemes = (current.musicThemes ?? []).filter((theme) => theme.id !== themeId);
      if (musicThemes.length === (current.musicThemes ?? []).length) return null;
      return { ...current, musicThemes };
    });
  }

  async function paint(context: GameSession, message: ChatMessage, automatic = false) {
    if (!settings.apiKey || sharedOperationState.paintClaims.current.has(message.id)) return;
    sharedOperationState.paintClaims.current.add(message.id);
    setPainting((state) => ({ ...state, [message.id]: "pending" }));
    let failed = false;
    try {
      await paintScene({
        session: context, message, apiKey: settings.apiKey, models: settings.models,
        autoCharacterPortraits: () => settingsRef.current.ui.autoCharacterPortraits,
        autoSceneImages: automatic ? () => settingsRef.current.ui.autoSceneImages : true,
        read: () => read(context.id), update: update(context.id),
      });
    } catch {
      failed = true;
    } finally {
      sharedOperationState.paintClaims.current.delete(message.id);
      const stillActive = read(context.id)?.activeMessages.some(({ id }) => id === message.id);
      setPainting((state) => {
        const next = { ...state };
        if (failed && stillActive) next[message.id] = "failed";
        else delete next[message.id];
        return next;
      });
    }
  }

  async function savePortrait(characterId: string, file?: File) {
    const campaignId = campaignStore.read().activeId;
    const character = campaignId ? read(campaignId)?.characterFacts.find(({ id }) => id === characterId) : undefined;
    if (!campaignId || !character || campaignMutationBusy()) throw new Error("This character is not available right now.");
    const anchor = character.visualAnchor?.trim();
    const scene = read(campaignId)?.activeMessages.findLast(({ role }) => role === "gm")?.prose.trim();
    if (!file && !anchor && !scene) throw new Error("Add a visual anchor or upload a portrait instead.");
    if (!file && !settings.apiKey) throw new Error("Add a Google AI Studio key in Settings to generate a portrait.");
    const claim = JSON.stringify([campaignId, characterId]);
    if (sharedOperationState.portraitClaims.current.has(claim)) throw new Error("A portrait for this character is already being saved.");
    sharedOperationState.portraitClaims.current.add(claim);
    try {
      const access = { read: () => read(campaignId), update: update(campaignId) };
      const saved = file
        ? await setCharacterPortrait({ ...access, characterId, load: () => readPortraitUpload(file) })
        : await ensureCharacterPortrait(campaignId, character, scene ?? "", {
          ...access, apiKey: settings.apiKey, models: settings.models,
        }, {
          world: read(campaignId)?.worldPrompt,
          physicalProperties: read(campaignId)?.playerProperties,
        }, true).catch((failure) => { throw new Error(describeTurnFailure(failure, "The portrait could not be generated. Try again, or upload one instead.")); });
      if (!saved) throw new Error("The character changed before the portrait could be saved.");
    } finally {
      sharedOperationState.portraitClaims.current.delete(claim);
    }
  }

  async function generateTurnarounds(characterId: string) {
    const campaignId = campaignStore.read().activeId;
    const target = campaignId ? read(campaignId) : null;
    const character = target?.characterFacts.find(({ id }) => id === characterId);
    if (!campaignId || !target || !character) throw new Error("This character is not available right now.");
    if (!settings.apiKey) throw new Error("Add a Google AI Studio key in Settings to generate reference views.");
    if (!character.referenceImageId) throw new Error("Generate or upload a portrait first — reference views build on it.");
    if (turnaroundGenerationActive(campaignId, characterId)) return;
    const generated = await generateCharacterTurnarounds({
      read: () => read(campaignId), update: update(campaignId),
      apiKey: settings.apiKey, model: settings.models.imageModel,
      onGenerationCost: generationCostReporter(campaignId),
      characterId,
      subject: {
        name: character.name, role: character.role, visualAnchor: character.visualAnchor,
        world: target.worldPrompt,
        scene: target.activeMessages.findLast(({ role }) => role === "gm")?.prose.trim(),
        physicalProperties: character.isPlayer ? target.playerProperties : undefined,
        inventorySummary: character.isPlayer
          ? target.ledger.inventory.filter((item) => item.holder.type === "player").map((item) => `${item.name} × ${item.quantity}${item.state ? ` — ${item.state}` : ""}`).join("; ") || undefined
          : undefined,
      },
    });
    if (!generated) throw new Error("Reference views could not be saved. Try again.");
  }

  /** False when a conversation had to stay open, so the action that would end it must not play. */
  function rememberDeclinedConversation(id: string, shift: ConversationShift) {
    const target = read(id);
    if (!target || target.activeDialogue || !shift.joining.length) return;
    const people = recentConversationDeclines.current.get(id) ?? new Map<string, number>();
    for (const personId of shift.joining) people.set(personId, target.turnCount);
    recentConversationDeclines.current.set(id, people);
  }

  function forgetDeclinedConversationPeople(id: string, peopleToForget: readonly string[]) {
    const people = recentConversationDeclines.current.get(id);
    if (!people) return;
    for (const personId of peopleToForget) people.delete(personId);
    if (!people.size) recentConversationDeclines.current.delete(id);
  }

  function recentlyDeclinedConversationNames(target: GameSession): string[] {
    const people = recentConversationDeclines.current.get(target.id);
    if (!people) return [];
    for (const [personId, turn] of people) {
      if (target.turnCount - turn > 10 || target.activeDialogue?.participantIds.includes(personId)) people.delete(personId);
    }
    if (!people.size) {
      recentConversationDeclines.current.delete(target.id);
      return [];
    }
    return target.characterFacts.filter(({ id }) => people.has(id)).map(({ name }) => name);
  }

  async function openConversation(id: string, shift?: ConversationShift | null) {
    if (!shift) return true;
    const { memoriesPreserved } = await openConversationShift({ read: () => read(id), update: update(id), apiKey: settings.apiKey, models: settings.models, onRetry: markStreamSlow, shift });
    if (memoriesPreserved) forgetDeclinedConversationPeople(id, shift.joining);
    return memoriesPreserved;
  }

  /** Whether everyone who was leaving has left. */
  async function closeConversation(id: string, shift?: ConversationShift | null, roll?: DiceRollResult) {
    if (!shift || await closeConversationShift({ read: () => read(id), update: update(id), apiKey: settings.apiKey, models: settings.models, onRetry: markStreamSlow, shift, roll })) return true;
    showError("Your turn is saved, but nobody has left the conversation yet. Try having them leave again.");
    return false;
  }

  async function send(
    value: string,
    opening = false,
    id = campaignStore.read().activeId,
    decided?: { baked: string; shift: ConversationShift | null },
    picked?: { kind: VectorKind | null },
  ) {
    const target = id ? read(id) : null;
    const action = value.trim();
    if (campaignMutationBusy() || !target || target.pendingCompression || (!opening && !action) || (!opening && target.pendingDiceCheck)) return;
    if (opening && target.turnCount !== 0) return;
    pendingDiceRecall.current = null;
    const localRequest = !opening && asksToEndChapter(target, action);
    if (localRequest && inEncounter(target)) {
      setNotice(chapterWait(target));
      return;
    }
    if (!localRequest && !settings.apiKey) {
      setShowSettings(true);
      return;
    }
    if (localRequest && target.activeMessages.length === 0) {
      showError("This chapter has no turns yet, so there is nothing to end.");
      return;
    }

    operationStore.write("turn");
    setNotice("");
    setInput("");
    saveActionDraft(target.id, localRequest ? "" : action);
    let recorded = false;
    let settled = true;
    let turnController: AbortController | null = null;
    const recordTurn: SessionUpdate = (transform, options) => {
      const next = update(target.id)(transform, options);
      if (!recorded && next && (next.pendingDiceCheck || next.turnCount !== target.turnCount || next.activeMessages.length !== target.activeMessages.length)) {
        recorded = true;
        // Another tab may already hold the next action.
        if (loadActionDraft(target.id).trim() === action) saveActionDraft(target.id, "");
      }
      return next;
    };
    if (!localRequest) {
      atBottom.current = true;
      startTurnStream(target, action, opening ? "planning" : target.difficulty === "sandbox" ? "remembering" : "reading");
    }
    // bake the typed input into in-fiction action text before anything downstream reads it —
    // thoughts and meta-commentary must never enter the transcript as if they were the action
    let bakedAction = decided?.baked ?? action;
    let recall: ReturnType<typeof startNarrationRecall> | undefined;
    let usingRecall = true;
    const beginRecall = () => {
      recall = startNarrationRecall({
        session: target, input: bakedAction, apiKey: settings.apiKey, models: settings.models,
        onGenerationCost: generationCostReporter(target.id, target.turnCount + 1),
        onRetry: () => { if (usingRecall) markStreamSlow(); },
      });
      void recall.catch(() => {});
    };
    if (!opening && !localRequest && !decided) {
      const pc = target.characterFacts.find((character) => character.isPlayer);
      const lastGmProse = target.activeMessages.findLast((message) => message.role === "gm")?.prose;
      // in danger, shouting or bargaining is just another action, and nobody needs warning twice
      const reading = activeDanger(target) ? Promise.resolve<ConversationShift>({ joining: [], leaving: [], ends: false }) : assessConversationShift({
        apiKey: settings.apiKey, model: settings.models.decisionModel, session: target, playerInput: action,
        recentlyDeclinedNames: recentlyDeclinedConversationNames(target),
        onGenerationCost: generationCostReporter(target.id, target.turnCount + 1),
      });
      bakedAction = await bakePlayerAction({
        apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking,
        input: action, characterName: pc?.name ?? "the player character",
        sceneExcerpt: lastGmProse?.slice(-600),
        suggestedActions: suggestions,
        onGenerationCost: generationCostReporter(target.id, target.turnCount + 1),
      }).catch(() => action);
      let shift: ConversationShift;
      if (picked) {
        shift = await reading;
        const hasShift = Boolean(shift.danger || shift.ends || shift.joining.length || shift.leaving.length);
        const pickedResolution = hasShift
          ? resolvePickedShift(picked.kind, shift, Boolean(target.activeDialogue))
          : "ask";
        if (pickedResolution === "confirm" || pickedResolution === "decline") {
          if (pickedResolution === "decline") rememberDeclinedConversation(target.id, shift);
          usingRecall = false;
          operationStore.write(null);
          streamStore.write(null);
          void send(action, false, target.id, { baked: bakedAction, shift: pickedResolution === "confirm" ? shift : null });
          return;
        }
        beginRecall();
      } else {
        beginRecall();
        shift = await reading;
      }
      const hasShift = Boolean(shift.danger || shift.ends || shift.joining.length || shift.leaving.length);
      if (hasShift) {
        usingRecall = false;
        setShiftPrompt({ sessionId: target.id, action, baked: bakedAction, shift });
        operationStore.write(null);
        streamStore.write(null);
        return;
      }
    }
    try {
      let dice;
      if (!opening && !localRequest && !target.pendingDiceCheck) {
        // Ending or expanding an active conversation can extract new journal entries.
        if (!recall && !(target.activeDialogue && decided?.shift
          && (decided.shift.ends || decided.shift.joining.some((id) => !target.activeDialogue?.participantIds.includes(id))))) beginRecall();
        const preparation = await prepareDiceForTurn({
          session: target, input: bakedAction, typedInput: action, conversationShift: decided?.shift ?? undefined, apiKey: settings.apiKey, models: settings.models, update: recordTurn, onProgress: advanceStreamPhase,
        });
        if (preparation.kind === "pending") {
          if (recall) pendingDiceRecall.current = {
            planId: preparation.pending.plan.id, input: bakedAction, session: target,
            model: settings.models.decisionModel, result: recall,
          };
          updateInput("", target.id);
          return;
        }
        if (preparation.kind === "resolved") dice = { plan: preparation.plan, roll: preparation.roll };
      }
      // the conversation changes only once the action really plays, so canceling a roll leaves it untouched
      if (!await openConversation(target.id, decided?.shift)) {
        settled = false;
        if (read(target.id)?.pendingDiceCheck) {
          showError(`${CONVERSATION_KEPT} Your roll is saved, so trying again will not roll again.`);
        } else {
          updateInput(action, target.id);
          showError(`${CONVERSATION_KEPT} Your action is still in the box below.`);
        }
        return;
      }
      const scene = read(target.id) ?? target;
      if (!opening && scene.activeDialogue) {
        const outcome = await runDialogueExchange({
          session: read(target.id) ?? target, input: bakedAction, typedInput: action, apiKey: settings.apiKey, models: settings.models,
          read: () => read(target.id), update: recordTurn,
          dice, recall,
          onMessage: speakReply,
          onRetry: markStreamSlow,
          onProgress: advanceStreamPhase,
          onProse: publishStreamProse,
        });
        if (outcome.interrupted) {
          const result = await exitDialogue({ interrupted: true, read: () => read(target.id), update: recordTurn, apiKey: settings.apiKey, models: settings.models, onRetry: markStreamSlow });
          settled = result.memoriesPreserved;
          setNotice(result.memoriesPreserved ? "The scene interrupts — the conversation is cut short." : `The scene interrupts. ${CONVERSATION_KEPT} Leave it to try again.`);
        } else settled = await closeConversation(target.id, decided?.shift, dice?.roll);
      } else {
        turnController = new AbortController();
        turnAbortController.current = turnController;
        const played = await runTurn({
          session: scene, input: bakedAction, typedInput: action, opening, startsDanger: Boolean(decided?.shift?.danger), apiKey: settings.apiKey, models: settings.models,
          autoCharacterPortraits: () => settingsRef.current.ui.autoCharacterPortraits,
          read: () => read(target.id), update: recordTurn,
          signal: turnController.signal,
          dice, recall,
          onProgress: advanceStreamPhase,
          onProse: publishStreamProse,
          onFactsError: (kind) => {
            if (kind !== "extraction-failed") return;
            settled = false;
            showError(MEMORY_LOST);
          },
          onRetry: markStreamSlow,
          onMessage: (message, narratedSession) => {
            if (settingsRef.current.ui.autoNarrationSpeech) listen(message, narratedSession);
          },
        });
        if (played && settingsRef.current.ui.autoSceneImages) void paint(played.session, played.message, true);
      }
    } catch (error) {
      settled = false;
      if (!localRequest) recordPlaytestEvent("turn-failed", { reason: turnFailureReason(error) });
      if (!turnController?.signal.aborted) {
        const current = read(target.id);
        const stale = error instanceof TurnCommitError && error.reason === "stale";
        const turnSaved = !stale && current !== null && current.turnCount !== target.turnCount;
        if (!turnSaved && !localRequest && !stale) {
          updateInput(action, target.id);
          // these describe a turn that never happened
        }
        showError(localRequest
          ? "The chapter request could not be saved."
          : stale
            ? turnFailureMessage(error)
          : turnSaved
            ? "Your turn was saved, but its follow-up work could not finish."
            : `${turnFailureMessage(error)} ${opening ? "Nothing was lost, so you can press Begin Story again." : "Your action is still in the box below."}`);
      }
    } finally {
      if (turnAbortController.current === turnController) turnAbortController.current = null;
      usingRecall = false;
      operationStore.write(null);
      streamStore.write(null);
      playQueuedAction(target.id, settled);
    }
  }

  useEffect(() => {
    sendRef.current = send;
  });

  async function confirmDice() {
    const target = session;
    if (!target?.pendingDiceCheck || campaignMutationBusy()) return;
    if (!settings.apiKey) {
      setShowSettings(true);
      return;
    }
    operationStore.write("turn");
    setNotice("");
    let turnController: AbortController | null = null;
    let settled = true;
    try {
      const committed = commitDiceRoll(target, update(target.id));
      if (!committed) throw new Error("The dice check could not be committed.");
      const pendingRecall = pendingDiceRecall.current;
      pendingDiceRecall.current = null;
      if (!target.pendingDiceCheck.roll) setDiceReveal({ sessionId: target.id, plan: committed.plan, roll: committed.roll });
      startTurnStream(target, committed.plan.playerInput, "remembering");
      if (!await openConversation(target.id, target.pendingDiceCheck.conversationShift)) {
        settled = false;
        showError(`${CONVERSATION_KEPT} Your roll is saved, so trying again will not roll again.`);
        return;
      }
      const current = read(target.id) ?? target;
      const recall = pendingRecall && pendingRecall.planId === committed.plan.id
        && pendingRecall.input === committed.plan.playerInput && pendingRecall.model === settings.models.decisionModel
        && pendingRecall.session.id === current.id && pendingRecall.session.turnCount === current.turnCount
        && diceRecallContext(pendingRecall.session) === diceRecallContext(current) ? pendingRecall.result : undefined;
      if (current.activeDialogue) {
        const outcome = await runDialogueExchange({
          session: current, input: committed.plan.playerInput, typedInput: committed.typedInput, apiKey: settings.apiKey, models: settings.models,
          read: () => read(target.id), update: update(target.id),
          dice: committed, recall,
          onMessage: speakReply,
          onRetry: markStreamSlow,
          onProgress: advanceStreamPhase,
          onProse: publishStreamProse,
        });
        if (outcome.interrupted) {
          const result = await exitDialogue({ interrupted: true, read: () => read(target.id), update: update(target.id), apiKey: settings.apiKey, models: settings.models, onRetry: markStreamSlow });
          settled = result.memoriesPreserved;
          setNotice(result.memoriesPreserved ? "The scene interrupts — the conversation is cut short." : `The scene interrupts. ${CONVERSATION_KEPT} Leave it to try again.`);
        } else settled = await closeConversation(target.id, target.pendingDiceCheck.conversationShift, committed.roll);
      } else {
        turnController = new AbortController();
        turnAbortController.current = turnController;
        const scene = await runTurn({
          session: current, input: committed.plan.playerInput, typedInput: committed.typedInput, opening: false, startsDanger: Boolean(target.pendingDiceCheck.conversationShift?.danger),
          apiKey: settings.apiKey, models: settings.models,
          autoCharacterPortraits: () => settingsRef.current.ui.autoCharacterPortraits,
          read: () => read(target.id), update: update(target.id),
          signal: turnController.signal,
          dice: committed, recall,
          onProgress: advanceStreamPhase,
          onProse: publishStreamProse,
          onFactsError: (kind) => {
            if (kind !== "extraction-failed") return;
            settled = false;
            showError(MEMORY_LOST);
          },
          onRetry: markStreamSlow,
          onMessage: (message, narratedSession) => {
            if (settingsRef.current.ui.autoNarrationSpeech) listen(message, narratedSession);
          },
        });
        if (scene && settingsRef.current.ui.autoSceneImages) void paint(scene.session, scene.message, true);
      }
    } catch (error) {
      settled = false;
      recordPlaytestEvent("turn-failed", { reason: turnFailureReason(error) });
      if (!turnController?.signal.aborted) {
        const current = read(target.id);
        const stale = error instanceof TurnCommitError && error.reason === "stale";
        showError(stale
          ? turnFailureMessage(error)
          : current && current.turnCount !== target.turnCount
            ? "Your turn was saved, but its follow-up work could not finish."
            : `${turnFailureMessage(error)} Your roll is saved, so trying again will not roll again.`);
      }
    } finally {
      if (turnAbortController.current === turnController) turnAbortController.current = null;
      operationStore.write(null);
      streamStore.write(null);
      playQueuedAction(target.id, settled);
    }
  }

  function cancelDice() {
    const target = session;
    if (!target?.pendingDiceCheck || target.pendingDiceCheck.status !== "awaiting-confirmation") return;
    pendingDiceRecall.current = null;
    const playerInput = target.pendingDiceCheck.typedInput ?? target.pendingDiceCheck.plan.playerInput;
    cancelDiceCheck(update(target.id));
    updateInput(playerInput, target.id);
  }

  async function leaveDialogue() {
    const target = session;
    if (!target?.activeDialogue || campaignMutationBusy()) return;
    operationStore.write("turn");
    setNotice("");
    try {
      const { memoriesPreserved } = await exitDialogue({
        read: () => read(target.id), update: update(target.id),
        apiKey: settings.apiKey, models: settings.models,
      });
      if (!memoriesPreserved) showError(`${CONVERSATION_KEPT} Try leaving again.`);
    } catch (error) {
      console.error("The conversation could not be closed", error);
      showError("The conversation could not be closed. Try leaving again.");
    } finally {
      operationStore.write(null);
    }
  }

  async function begin(worldPrompt: string, characterPrompt: string, playerProperties: CharacterSetupProperties, portrait: string | undefined, worldFitNote: string | undefined, setup: { difficulty: GameDifficulty; sheet?: CharacterSheetProposal; worldCast?: { name: string; summary: string; portrait?: string }[]; systemPressures?: import("../lib/types").SystemPressure[] }) {
    if (!setupOpen.current || campaignMutationBusy() || campaignStore.read().unavailable) return;
    operationStore.write("setup");
    setNotice("");
    const now = new Date().toISOString();
    const referenceImageId = portrait ? crypto.randomUUID() : undefined;
    const playerName = playerProperties.name
      || characterPrompt.match(/^[^\S\r\n]*(?:name|character name):\s*([^\r\n]+)/im)?.[1].trim().slice(0, 80)
      || characterPrompt.match(/^[ \t]*([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,2})(?=[ \t]*[,\n\u2014.-])/m)?.[1]?.slice(0, 80)
      || characterPrompt.match(/([A-Z][a-z]+(?:[ \t]+[A-Z][a-z]+){0,2})(?=[ \t]*,[ \t]+(?:a|an|the)[ \t])/)?.[1]?.slice(0, 80)
      || "Player Character";
    const provisionalTitle = fallbackCampaignTitle(worldPrompt);
    const cast = (setup.worldCast ?? []).slice(0, 6);
    const worldCastEntries = cast.map((entry) => ({
      id: crypto.randomUUID(), name: entry.name, isPlayer: false, role: entry.summary.slice(0, 120),
      knownFacts: [], ignorantOf: [], visualAnchor: entry.summary,
      ...(entry.portrait ? { referenceImageId: crypto.randomUUID() } : {}),
    }));
    const next: GameSession = {
      id: crypto.randomUUID(), title: provisionalTitle, worldPrompt, characterPrompt, difficulty: setup.difficulty,
      playerProperties: Object.keys(playerProperties).length ? playerProperties : undefined,
      ...(worldFitNote ? { worldFitNote } : {}),
      createdAt: now, updatedAt: now, chapters: [], activeMessages: [],
      ledger: {
        ...createEmptyCampaignLedger(),
        inventory: (setup.sheet?.startingInventory ?? []).map((item) => ({
          id: crypto.randomUUID(), name: item.name, quantity: item.quantity,
          holder: { type: "player" as const }, state: item.description || undefined, firstTurn: 0, updatedTurn: 0,
        })),
      },
      ...(setup.sheet ? { playerMechanics: setup.sheet.mechanics } : {}),
      characterFacts: [{
        id: "pc", name: playerName, isPlayer: true, role: "Player character",
        knownFacts: [], ignorantOf: [], visualAnchor: characterPrompt, referenceImageId,
      }, ...worldCastEntries],
      visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null,
      turnCount: 0, recentSceneImageIds: [],
      gmChat: [], narrationTweaks: [],
      ...(setup.systemPressures?.length ? {
        systemPressures: setup.systemPressures.map((pressure, index) => ({ ...pressure, id: `pressure-${index + 1}` })),
      } : {}),
    };
    const castPortraits: { id: string; dataUrl: string }[] = worldCastEntries
      .filter((entry) => entry.referenceImageId)
      .map((entry) => ({ id: entry.referenceImageId as string, dataUrl: cast.find((c) => c.name === entry.name)?.portrait as string }));
    const savedImageIds: string[] = [];
    let campaignSaved = false;
    try {
      if (portrait && referenceImageId) {
        await saveSceneImage(referenceImageId, portrait);
        savedImageIds.push(referenceImageId);
      }
      for (const castImage of castPortraits) {
        await saveSceneImage(castImage.id, castImage.dataUrl);
        savedImageIds.push(castImage.id);
      }
      await saveSession(next);
      const current = campaignStore.read();
      const sessions = current.sessions.some(({ id }) => id === next.id)
        ? current.sessions.map((saved) => saved.id === next.id ? next : saved)
        : [next, ...current.sessions];
      campaignStore.write({ ...current, sessions });
      campaignSaved = true;
      discardSetupDraft();
      selectSession(next.id);
    } catch {
      if (!campaignSaved && savedImageIds.length) await deleteSceneImages(savedImageIds).catch(() => {});
      showError(portrait && !savedImageIds.includes(referenceImageId ?? "")
        ? "The portrait could not be saved. Try another image or remove it to begin without a portrait."
        : "The campaign could not be saved or opened. Check your browser storage.");
      return;
    } finally {
      operationStore.write(null);
    }
    if (settings.apiKey) {
      void generateCampaignTitle({
        apiKey: settings.apiKey, model: settings.models.mechanicsModel,
        worldPrompt, characterPrompt,
        onGenerationCost: generationCostReporter(next.id),
      }).then((title) => {
        update(next.id)((current) => current.title === provisionalTitle ? { ...current, title } : current);
      }).catch(() => {});
      // full-body turnaround references generate automatically once the sheet is complete —
      // inventory-aware, since they become the canonical reference for scene generation.
      // gated on the same automatic-media setting as character portraits: manual-media presets
      // (cheapest) promise no image charges the player did not ask for
      if (portrait && referenceImageId && settings.ui.autoCharacterPortraits) {
        const access = { read: () => read(next.id), update: update(next.id) };
        void generateCharacterTurnarounds({
          ...access,
          apiKey: settings.apiKey, model: settings.models.imageModel,
          onGenerationCost: generationCostReporter(next.id),
          characterId: "pc",
          subject: {
            name: playerName, visualAnchor: characterPrompt, world: worldPrompt,
            physicalProperties: playerProperties,
            inventorySummary: (setup.sheet?.startingInventory ?? []).map((item) => `${item.name} × ${item.quantity}${item.description ? ` — ${item.description}` : ""}`).join("; ") || undefined,
          },
        }).catch((failure) => console.error("Turnaround generation failed", failure));
      }
    }
    void send("", true, next.id);
  }

  async function deriveSheet(input: {
    worldPrompt: string;
    characterPrompt: string;
    properties: CharacterSetupProperties;
    difficulty: GameDifficulty;
    currentSheet?: unknown;
    tweakRequest?: string;
  }): Promise<CharacterSheetProposal & { adjustments: string[] }> {
    if (!settings.apiKey) throw new Error("A Google AI Studio key is required.");
    return deriveCharacterSheet({
      apiKey: settings.apiKey, model: settings.models.mechanicsModel,
      thinkingLevel: settings.models.mechanicsThinking,
      progression: "starting",
      ...input,
    });
  }

  function setCompression(wanted: boolean) {
    if (campaignMutationBusy() || !session?.activeMessages.length || (wanted && inEncounter(session))) return;
    try {
      update(session.id)((current) => ({
        ...current, pendingCompression: wanted ? compressionProposal(current, "End Chapter requested") : null,
      }));
      setNotice("");
    } catch {
      showError("The chapter request could not be saved.");
    }
  }

  async function compress() {
    if (campaignMutationBusy() || !session?.pendingCompression) return;
    if (!settings.apiKey) {
      setShowSettings(true);
      return;
    }
    const id = session.id;
    operationStore.write("chapter");
    setNotice("");
    narrationSpeech.stop();
    try {
      await confirmChapter({ read: () => read(id), update: update(id), apiKey: settings.apiKey, models: settings.models });
      if (read(id)?.activeMessages.length === 0) clearArchivedPaintStatuses(session.activeMessages);
    } catch {
      showError("The chapter could not be ended. Your turns are still saved.");
    } finally {
      operationStore.write(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isQueued) return;
    if (catchingUp) queueAction(input);
    else void send(input);
  }

  function closeTopbarMenu() {
    if (topbarMenu.current) topbarMenu.current.open = false;
  }

  // automation API: the exact handlers the buttons call, exposed for test drivers and
  // future native shells. same-origin only — this crosses no trust boundary in a
  // local-first app. re-assigned every render so closures never go stale.
  useEffect(() => {
    const automation = {
      campaigns: () => campaignStore.read().sessions.map(({ id, title, turnCount, chapters, updatedAt }) => ({ id, title, turnCount, chapterCount: chapters.length, updatedAt })),
      activeId: () => campaignStore.read().activeId,
      readState: (id?: string) => {
        const target = id ? read(id) : (campaignStore.read().activeId ? read(campaignStore.read().activeId as string) : null);
        return target ? JSON.parse(JSON.stringify(target)) : null;
      },
      isBusy: () => Boolean(operationStore.read() || driveSyncing),
      hasApiKey: () => Boolean(settings.apiKey),
      newStory: () => newStory(false),
      selectSession: (id: string | null) => selectSession(id),
      deriveSheet: (input: Parameters<typeof deriveSheet>[0]) => deriveSheet(input),
      begin: (...args: Parameters<typeof begin>) => begin(...args),
      send: (value: string) => send(value),
      confirmDice: () => confirmDice(),
      cancelDice: () => cancelDice(),
      proposeCompression: () => setCompression(true),
      compress: () => compress(),
    };
    Object.assign(window, { litednd: automation });
  });

  const blocked = Boolean(operation || driveSyncing || session?.pendingCompression);
  const mutationLocked = Boolean(operation) || driveSyncing || campaigns.loading || campaigns.unavailable;
  const chapter = (session?.chapters.length ?? 0) + 1;
  // the narration is saved and readable, and only its follow-up work is still running
  const catchingUp = Boolean(operation === "turn" && activeStream && !streamDraftVisible && !driveSyncing && !session?.pendingCompression && !session?.pendingDiceCheck);
  const composerLocked = blocked && !catchingUp;
  const isQueued = Boolean(queuedAction && queuedAction.sessionId === session?.id);
  const hasActionDeck = Boolean(session && (!activeStream || catchingUp) && !session.pendingCompression && suggestions.length);
  useEffect(() => {
    if (!actionsOpen || suggestionsHeld || !hasActionDeck) clearSuggestionInteraction();
  }, [actionsOpen, suggestionsHeld, hasActionDeck, clearSuggestionInteraction]);
  function paintMessage(message: ChatMessage) {
    if (session && settings.apiKey) void paint(session, message);
    else setShowSettings(true);
  }
  async function deepenThought(message: ChatMessage, thoughtId: string) {
    if (!session) return null;
    if (!settings.apiKey) {
      setShowSettings(true);
      throw new Error("An API key is required to go deeper.");
    }
    return deepenInlineThought(session.id, message.id, thoughtId, { read: () => read(session.id), update: update(session.id), apiKey: settings.apiKey, models: settings.models });
  }
  async function revealThought(message: ChatMessage, thoughtId: string) {
    if (!session) return null;
    if (!settings.apiKey) {
      setShowSettings(true);
      throw new Error("An API key is required to reveal a safe thought.");
    }
    return revealInlineThought(session.id, message.id, thoughtId, { read: () => read(session.id), update: update(session.id), apiKey: settings.apiKey, models: settings.models });
  }
  const currentActions = useRef<Pick<MessageActions, "paint" | "listen" | "deepen" | "reveal" | "regenerate" | "navigateVariant" | "speech">>(null);
  useLayoutEffect(() => {
    currentActions.current = {
      paint: paintMessage,
      listen,
      deepen: deepenThought,
      reveal: revealThought,
      regenerate: (message) => { void regenerateGmTurn(message); },
      navigateVariant,
      speech: narrationSpeech,
    };
  });
  const messageActions = useMemo<MessageActions>(() => ({
    paint: (message) => currentActions.current?.paint(message),
    listen: (message) => currentActions.current?.listen(message),
    deepen: async (message, thoughtId) => currentActions.current?.deepen(message, thoughtId) ?? null,
    reveal: async (message, thoughtId) => currentActions.current?.reveal(message, thoughtId) ?? null,
    regenerate: (message) => currentActions.current?.regenerate(message),
    navigateVariant: (message, index) => currentActions.current?.navigateVariant(message, index),
    edit: setEditTurnId,
    editInput: setEditInputMessageId,
    journal: setJournal,
    speech: {
      seek: (position) => currentActions.current?.speech.seek(position),
      skip: (seconds) => currentActions.current?.speech.skip(seconds),
      setRate: (rate) => currentActions.current?.speech.setRate(rate),
    },
  }), []);
  const playback = narrationSpeech.playback;
  const renderMessage = (message: ChatMessage) => session && <CommittedMessage
    key={message.id} message={message} session={session}
    painting={painting[message.id]} locked={mutationLocked} gmMode={gmMode}
    speech={playback?.messageId === message.id ? playback : undefined}
    canEditTurn={editableLatestGm && latestGm?.id === message.id}
    canEditInput={Boolean(gmMode && message.role === "player" && editableLatestGm && latestGm && message.turnNumber === latestGm.turnNumber && !message.dialogue)}
    actions={messageActions} links={characterLinks} />;
  const liveTurn = session && <LiveTurn session={session} busy={operation === "turn"} links={characterLinks} ui={settings.ui}
    notice={notice} onConfirm={() => void confirmDice()} onCancel={cancelDice} onScroll={scrollIfFollowing} />;

  return (
    <div className="game-shell" data-dialogue={session?.activeDialogue ? "" : undefined} data-danger={danger ? "" : undefined}>
      {session && <SceneBackdrop imageId={session.activeMessages.findLast(({ sceneImageId }) => sceneImageId)?.sceneImageId} />}
      <header className="top-bar">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button type="button" className="flex items-center gap-3 rounded-sm text-left disabled:cursor-default"
              aria-label={session || showSetup ? "LiteDnD — Main Menu" : undefined} disabled={Boolean(operation) || (!session && !showSetup)}
              onClick={() => changeSession(null)}>
              <BrandMark />
              <span className="font-serif text-xl font-semibold tracking-tight sm:text-2xl">LiteDnD</span>
            </button>
            {session && <span className="chapter-badge max-[420px]:hidden">Chapter {chapter}</span>}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            {session && gmMode && <button type="button" className="button max-lg:hidden! border-amber-400/50! text-amber-200!" aria-pressed="true"
              title="Turn off GM Mode" onClick={() => setGmModeId(null)}><Pencil size={14} aria-hidden="true" /> GM Mode on</button>}
            <span role="status" className="sr-only">{download === "saved" ? "Save exported" : download === "saving" ? "Exporting save" : ""}</span>
            {session && <>
              <button type="button" className="button max-lg:hidden! aria-pressed:border-amber-400/50! aria-pressed:text-amber-200! lg:inline-flex" aria-pressed={showMusic}
                onClick={() => setShowMusic((open) => !open)}><Music size={14} aria-hidden="true" /> Music</button>
              <button type="button" className="button relative max-lg:hidden! lg:inline-flex" onClick={() => setShowGmChat(true)}><Info size={14} aria-hidden="true" /> GM Tools
                {pendingNarratorNotices > 0 && <span className="absolute -right-1.5 -top-1.5 grid size-4.5 place-items-center rounded-full bg-amber-400 text-[10px] font-bold text-stone-950" aria-label={`${pendingNarratorNotices} narrator notices`}>{pendingNarratorNotices}</span>}
              </button>
            </>}
            {(session || showSetup) && <button type="button" className={session ? "button max-lg:hidden!" : "button"} aria-label="Main Menu" disabled={Boolean(operation)} onClick={() => changeSession(null)}>
              <House size={15} aria-hidden="true" /><span className="hidden sm:inline">Main Menu</span>
            </button>}
            {session && <button type="button" className="button" onClick={() => setJournal({})} aria-label="Open story journal">
              <BookOpen size={16} /><span className="hidden sm:inline">Journal</span>
            </button>}
            {!session && <button type="button" className="button" onClick={() => setShowFeedback(true)} aria-label="Feedback and bug report" title="Feedback / bug report">
              <Bug size={16} /><span className="hidden sm:inline">Feedback</span>
            </button>}
            {PLAYTEST && <PlaytestTools session={session} view={showSettings ? "settings" : showFeedback ? "feedback" : journal ? "journal" : showGmChat ? "gm-tools" : session ? "story" : showSetup ? "setup" : "main-menu"} />}
            <button type="button" className="button" onClick={() => setShowSettings(true)} aria-label="Settings">
              <Settings size={16} /><span className="hidden sm:inline">Settings</span>
            </button>
            {session && <details ref={topbarMenu} className="relative"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) closeTopbarMenu();
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") closeTopbarMenu();
              }}>
              <summary aria-label="More game actions" className="button grid size-9 cursor-pointer list-none place-items-center px-0! [&::-webkit-details-marker]:hidden">
                <MoreHorizontal size={17} aria-hidden="true" />
              </summary>
              <div className="absolute right-0 top-full z-40 menu-pop mt-2 grid w-56 gap-1 rounded-xl border border-stone-700 bg-stone-950/98 p-1.5 shadow-xl shadow-black/40">
                {session && <button type="button" className="button justify-start!" disabled={download === "saving"} onClick={() => { closeTopbarMenu(); void downloadSave(); }}>
                  <Download size={15} aria-hidden="true" /> {download === "saved" ? "Exported" : download === "saving" ? "Exporting…" : "Export save"}
                </button>}
                {session && <button type="button" className="button justify-start! aria-pressed:border-amber-400/50! aria-pressed:text-amber-200! lg:hidden!" aria-pressed={showMusic}
                  onClick={() => { closeTopbarMenu(); setShowMusic((open) => !open); }}><Music size={14} aria-hidden="true" /> Music</button>}
                {session && <button type="button" className="button justify-start! aria-pressed:border-amber-400/50! aria-pressed:text-amber-200!" aria-pressed={gmMode}
                  onClick={() => { closeTopbarMenu(); setGmModeId(gmMode ? null : session.id); }}><Pencil size={14} aria-hidden="true" /> GM Mode</button>}
                {session && <button type="button" className="button justify-start! lg:hidden!" onClick={() => { closeTopbarMenu(); setGmChatView("chat"); setShowGmChat(true); }}><Info size={14} aria-hidden="true" /> GM Tools
                  {pendingNarratorNotices > 0 && <span className="ml-auto grid size-4.5 place-items-center rounded-full bg-amber-400 text-[10px] font-bold text-stone-950">{pendingNarratorNotices}</span>}
                </button>}
                {session && <button type="button" className="button justify-start! lg:hidden!" onClick={() => { closeTopbarMenu(); setGmChatView("character"); setShowGmChat(true); }}>
                  <UserRound size={14} aria-hidden="true" /> Character sheet
                </button>}
                {session && <button type="button" className="button justify-start! lg:hidden!" onClick={() => { closeTopbarMenu(); setJournal({ tab: "World", focusInventory: true }); }}>
                  <Package size={14} aria-hidden="true" /> Inventory
                </button>}
                {session && <button type="button" className="button justify-start!" disabled={blocked || !session.activeMessages.length || inEncounter(session)} aria-describedby={inEncounter(session) ? "end-chapter-wait" : undefined}
                  onClick={() => { closeTopbarMenu(); setCompression(true); }}><Bookmark size={14} aria-hidden="true" /> End Chapter</button>}
                {session && inEncounter(session) && <p id="end-chapter-wait" className="px-3 text-xs text-stone-400">{chapterWait(session)}</p>}
                <button type="button" className="button justify-start!" onClick={() => { closeTopbarMenu(); setShowFeedback(true); }}><Bug size={14} aria-hidden="true" /> Feedback</button>
                <button type="button" className="button justify-start! lg:hidden!" disabled={Boolean(operation)}
                  onClick={() => { closeTopbarMenu(); changeSession(null); }}><House size={14} aria-hidden="true" /> Main Menu</button>
              </div>
            </details>}
          </div>
        </div>
      </header>

      {campaigns.loading ? <main className="mx-auto flex max-w-2xl items-center gap-3 px-6 py-16 text-stone-300" role="status">
        <LoaderCircle className="motion-safe:animate-spin" size={17} aria-hidden="true" /> Loading saved campaigns…
      </main> : campaigns.unavailable ? <main className="mx-auto max-w-2xl px-6 py-16" role="alert">
        Saved campaigns could not be read. Check this browser’s storage before starting another story.
      </main> : !session ? <>
        {notice && <p role="alert" className="mx-auto mt-5 px-5 text-sm text-rose-300">{notice}</p>}
        {campaigns.unreadable ? <p role="alert" className="mx-auto mt-5 max-w-2xl px-5 text-sm text-rose-300">
          {campaigns.unreadable === 1 ? "A saved campaign is damaged and is not shown. It has" : `${campaigns.unreadable} saved campaigns are damaged and are not shown. They have`} not been deleted from this browser.
        </p> : null}
        {showSetup ? <SetupFlow initialDraft={setupDraft ?? undefined} hasKey={Boolean(settings.apiKey)} locked={mutationLocked} onSettings={() => setShowSettings(true)} onBegin={begin} onDeriveSheet={deriveSheet} onImport={restoreSave}
          onGeneratePortrait={(world, visualAnchor, physicalProperties) => generateReferencePortrait({
            apiKey: settings.apiKey, model: settings.models.imageModel,
            subject: { world, visualAnchor, physicalProperties, role: "Player character" },
          })}
          onTweakPortrait={(world, visualAnchor, physicalProperties, portrait, instruction) => reviseReferencePortrait({
            apiKey: settings.apiKey, model: settings.models.imageModel, portrait, instruction,
            subject: { world, visualAnchor, physicalProperties, role: "Player character" },
          })}
          onGenerateWorldBrief={(worldPrompt) => generateWorldBrief({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking, worldPrompt,
          })}
          onReviseWorldBrief={(input) => reviseWorldBrief({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking, ...input,
          })}
          onPaintBriefEntity={({ name, summary, worldPrompt }) => generateReferencePortrait({
            apiKey: settings.apiKey, model: settings.models.imageModel,
            subject: { world: worldPrompt, visualAnchor: summary, physicalProperties: {}, role: "a person of this world", name },
          })}
          autoPaintBriefCast={settings.ui.autoCharacterPortraits}
          onAssistant={(kind, input) => reviseSetupWithAssistant({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking, kind, ...input,
          })}
          onCharacterSuggestions={(worldPrompt, previousLabels) => generateCharacterSuggestions({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking, worldPrompt, previousLabels,
          })}
          onAssessWorldFit={(worldPrompt, characterProperties) => assessCharacterWorldFit({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking, worldPrompt, characterProperties,
          })} />
          : <MainMenu sessions={campaigns.sessions.filter(({ id }) => !deletedCampaigns.some((deleted) => deleted.id === id))} locked={Boolean(operation) || driveSyncing} onNew={() => newStory(false)}
              setupDraft={setupDraft} onContinueSetup={() => newStory(true)} onDiscardSetup={discardSetupDraft}
              apiKeyNeeded={!settings.apiKey} onOpenSettings={() => setShowSettings(true)}
              cloudBackup={PLAYTEST ? undefined : <DriveBackupSuggestion onOpenSettings={() => setShowSettings(true)} />}
              onResume={changeSession} onDelete={deleteWithUndo} onImport={restoreSave} onRename={renameCampaignById} />}
      </> : <>
        <main ref={thread} className="story-thread focus-visible:outline-none!" tabIndex={-1} aria-label="Story" style={{ fontSize: `${settings.ui.storyFontScale}%` }}
          onPointerDown={noteUserThreadScroll}
          onWheel={noteUserThreadScroll} onTouchMove={noteUserThreadScroll}
          onKeyDown={(event) => {
            if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) noteUserThreadScroll();
          }}
          onScroll={(event) => {
          const el = event.currentTarget;
          const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
          atBottom.current = distance < 80;
          setAwayFromLatest(distance > 240);
          if (userScrollPending.current) {
            userScrollPending.current = false;
            window.clearTimeout(userScrollTimeout.current);
            if (suggestionsHeldRef.current && distance <= 80) {
              userReturnedToBottomRef.current = true;
              if (turnFinishedRef.current) releaseSuggestionHold();
            }
          }
        }}>
          <div className={`mx-auto w-full max-w-5xl space-y-7 px-5 pb-10 pt-8 sm:px-9 ${illustrated ? "md:max-w-[82rem]" : "sm:pt-12"}`}>
            <div className="chapter-heading max-w-2xl">
              <p className="eyebrow">Chapter {chapter}</p>
              <div className="mt-2 flex items-start gap-2">
                <h1 className="min-w-0 text-balance break-words font-serif text-3xl sm:text-4xl">{session.title}</h1>
                <button type="button" className="icon-button mt-1 size-8! shrink-0" aria-label="Rename campaign" onClick={() => setRenamingCampaign(true)}>
                  <Pencil size={14} aria-hidden="true" />
                </button>
              </div>
              {gmMode && <p className="mt-2 inline-flex rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-1 text-xs text-amber-200">GM Mode: hidden knowledge and turn editing visible</p>}
            </div>
            {segments.map((segment, index) => segment.block
              ? <StoryBlockFrame key={segment.block.id} session={session} block={segment.block} messages={segment.messages}
                  movedOn={index < segments.length - 1 || Boolean(activeStream)} leaveDisabled={mutationLocked || Boolean(session.pendingDiceCheck)}
                  onOpen={setJournal} onLeave={() => setLeaveDialoguePromptId(session.id)}>
                  {segment.messages.map(renderMessage)}
                  {!segment.block.ended && liveTurn}
                </StoryBlockFrame>
              : segment.messages.map(renderMessage))}
            {!storyBlocks?.some(({ ended }) => !ended) && !danger && liveTurn}
            <PreviouslyCard key={session.id} session={session} onOpenChapters={() => setJournal({ tab: "Chapters" })} />
            {!activeStream && operation !== "turn" && session.turnCount === 0 && <button type="button" className="button button-primary" disabled={blocked} onClick={() => void send("", true)}>Begin Story</button>}
            {!activeStream && !session.activeMessages.length && session.turnCount > 0 && <p className="text-stone-400">The previous chapter is safe in your journal. What do you do next?</p>}
          </div>
        </main>

        <footer className="composer relative">
          {awayFromLatest && <button type="button" className="button jump-latest" onClick={jumpToLatest}>
            <ArrowDown size={14} aria-hidden="true" /> Jump to latest
          </button>}
          <div className={`mx-auto flex max-h-[62dvh] flex-col overflow-y-auto px-5 sm:px-9 ${illustrated ? "max-w-[82rem]" : "max-w-5xl"}`}>
            {hasActionDeck && <div className="flex shrink-0 items-center justify-between gap-3 py-1.5">
              {hasActionDeck && <button type="button" className="subtle-button ml-auto rounded-full px-3 py-1.5" aria-expanded={actionsOpen && !suggestionsHeld} aria-controls="action-drawer"
                onClick={() => {
                  if (suggestionsHeld) {
                    if (!actionsOpen) setActionsOpen(true);
                    releaseSuggestionHold();
                  } else setActionsOpen(!actionsOpen);
                }}>
                <ChevronDown className={actionsOpen && !suggestionsHeld ? "" : "rotate-180"} size={15} aria-hidden="true" />
                {actionsOpen && !suggestionsHeld ? "Hide suggestions" : "Show suggestions"}
              </button>}
            </div>}
            {isQueued && <p role="status" className="mb-3 text-sm text-stone-300">Your action plays as soon as the last turn is saved.</p>}
            {notice && <p role="status" className="mb-3 text-sm text-rose-300">{notice}</p>}
            {session.pendingCompression && <section className="compression-banner my-3" aria-label="End of chapter">
              <p className="text-sm"><strong>{session.pendingCompression.reason}</strong> — End Chapter {chapter} here? Its story is summed up in your journal, and the next chapter begins.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="button button-primary" disabled={mutationLocked} onClick={() => void compress()}>
                  {operation === "chapter" ? "Ending chapter…" : "End Chapter"}
                </button>
                <button type="button" className="button" disabled={mutationLocked} onClick={() => setCompression(false)}>Keep Playing</button>
              </div>
            </section>}
            <form onSubmit={submit} data-compact={!composerExpanded && !input.trim() ? "" : undefined} className="composer-form mb-3 shrink-0 rounded-2xl border border-stone-700/80 bg-[#201c18] transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
              <textarea ref={composerInput} className="block max-h-44 min-h-[3.4rem] w-full resize-none overflow-y-auto bg-transparent px-4 pb-1 pt-3 leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60 sm:min-h-[4.15rem] sm:pt-3.5" rows={2} aria-label="Your action" aria-describedby="composer-shortcuts" placeholder={"What do you do?"}
                value={input} onChange={(event) => updateInput(event.target.value)}
                onFocus={() => { window.clearTimeout(composerCollapse.current); setComposerExpanded(true); }}
                // Collapsing on the same press would move the button being pressed.
                onBlur={() => { composerCollapse.current = window.setTimeout(() => setComposerExpanded(false), 250); }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  if (input.trim()) event.currentTarget.form?.requestSubmit();
                }}
                disabled={composerLocked || session.turnCount === 0 || Boolean(session.pendingDiceCheck)} />
              <div className="flex items-center justify-between gap-3 pb-2 pl-4 pr-2">
                <p id="composer-shortcuts" className="text-xs leading-snug text-stone-400 max-sm:sr-only [[data-compact]_&]:sr-only">Enter adds a new line · Ctrl/⌘ + Enter sends</p>
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  <DictationButton key={session.id} apiKey={settings.apiKey} model={settings.models.sttModel}
                    vocabulary={[...new Set([session.playerProperties?.name, ...session.characterFacts.map(({ name }) => name)].filter((name): name is string => Boolean(name?.trim())))]}
                    disabled={composerLocked || session.turnCount === 0}
                    onText={(text) => {
                      const current = composerInput.current?.value ?? "";
                      updateInput(current.trim() ? current.trimEnd() + " " + text : text);
                      showError("");
                    }}
                    onError={showError} onMissingKey={() => setShowSettings(true)} onGenerationCost={generationCostReporter(session.id)} />
                  {isQueued
                    // the keys stop this press from landing on the Send button that replaces it
                    ? <button key="cancel" type="button" className="button min-h-10 shrink-0 rounded-xl!" onClick={() => queuedActionStore.write(null)}>Don&apos;t send</button>
                    : <button key="send" type="submit" className="button button-primary min-h-10 shrink-0 rounded-xl!" disabled={composerLocked || session.turnCount === 0 || !input.trim() || Boolean(session.pendingDiceCheck)}>
                    <ArrowUp size={16} aria-hidden="true" /> Send
                  </button>}
                </div>
              </div>
            </form>
            <div id="action-drawer" className="pb-4" hidden={!actionsOpen || suggestionsHeld || !hasActionDeck}>
            {hasActionDeck && <section className="mb-3" aria-label="Possible vectors">
              <p className="sr-only">{session.activeDialogue ? "Ways to answer" : "Suggested actions"}</p>
              {combineModeSource !== null && <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-amber-200/25 bg-amber-200/5 px-3 py-2 text-xs text-amber-100" role="status" aria-live="polite">
                <span>Tap another suggestion to combine it with {combineModeSource + 1}</span>
                <button type="button" className="subtle-button shrink-0 rounded-full px-2.5 py-1 text-xs!" onClick={clearSuggestionInteraction}>Cancel</button>
              </div>}
              <div ref={suggestionStrip} className="suggestion-strip">
                {suggestions.map((vector, index) => {
                  const text = stripStoryMarkup(vector);
                  const combined = index >= baseSuggestionPairs.length ? combinedSuggestions[index - baseSuggestionPairs.length] : null;
                  const kind = suggestionKinds[index] ?? null;
                  const startsConversation = kind === "talk";
                  const isCombineSource = combineModeSource === index;
                  return <div key={combined?.id ?? `${latestGmMessage?.id}-${index}`} data-suggestion-index={index}
                    data-combine-source={isCombineSource ? "" : undefined}
                    data-drop-target={suggestionDrag?.active && suggestionDrag.targetIndex === index ? "" : undefined}
                    style={{ "--order": index } as CSSProperties}
                    className={`suggestion relative flex ${isCombineSource ? "z-10 -translate-y-1 rounded-xl ring-2 ring-amber-300 shadow-lg" : ""} ${suggestionDrag?.active && suggestionDrag.targetIndex === index ? "rounded-xl ring-2 ring-amber-300" : ""}`}>
                    <button type="button" className={`vector flex w-full max-w-full items-start gap-2.5 rounded-xl! py-2.5! pl-3! text-left text-xs! leading-snug [overflow-wrap:anywhere] focus-visible:outline-offset-[-2px]! ${combined ? "pr-20!" : "pr-12!"}`}
                      disabled={composerLocked}
                      onPointerDown={(event) => onSuggestionPointerDown(event, index)}
                      onPointerMove={onSuggestionPointerMove}
                      onPointerUp={onSuggestionPointerUp}
                      onPointerCancel={cancelSuggestionDrag}
                      onLostPointerCapture={cancelSuggestionDrag}
                      onClick={() => {
                        if (suppressSuggestionClick.current) {
                          suppressSuggestionClick.current = false;
                          return;
                        }
                        const sourceIndex = combineModeSourceRef.current;
                        if (sourceIndex !== null) {
                          if (sourceIndex >= 0 && sourceIndex < suggestions.length && sourceIndex !== index) {
                            combineSuggestionIndices(sourceIndex, index);
                          }
                          setCombineModeSource(null);
                          return;
                        }
                        if (catchingUp) queueAction(text, kind);
                        else void send(vector, false, session?.id, undefined, { kind });
                      }}>
                      <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full border border-amber-200/30 bg-amber-200/10 text-[11px] font-semibold tabular-nums text-amber-200/90" aria-hidden="true">{index + 1}</span>
                      <span className="min-w-0">{text}{kind && <span className={`ml-1 inline-flex align-middle ${startsConversation ? "text-amber-300" : "text-rose-300"}`}
                        title={startsConversation ? "starts a conversation" : "risky"}>
                        {startsConversation ? <MessageCircle size={13} aria-hidden="true" /> : <Swords size={13} aria-hidden="true" />}
                        <span className="sr-only">{startsConversation ? "starts a conversation" : "risky"}</span>
                      </span>}</span>
                    </button>
                    <button type="button" className="subtle-button absolute inset-y-0 right-0 w-11 rounded-r-xl text-amber-200/70! hover:text-amber-100! focus-visible:outline-offset-[-2px]!" disabled={composerLocked || Boolean(session.pendingDiceCheck)}
                      aria-label={`Edit before sending: ${text}`} title="Edit before sending" onClick={() => editSuggestion(text)}>
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                    {combined && <button type="button" className="subtle-button absolute inset-y-0 right-10 w-8 rounded-none! text-stone-300! hover:text-rose-200! focus-visible:outline-offset-[-2px]!"
                      disabled={composerLocked} aria-label={`Remove combined suggestion ${index + 1}`} title="Remove combined suggestion"
                      onClick={() => removeCombinedSuggestion(combined.id)}><X size={13} aria-hidden="true" /></button>}
                  </div>;
                })}
              </div>
              {combineHintVisible && <p className="mt-1.5 px-1 text-xs text-stone-400">{coarsePointer
                ? "Hold a suggestion, then tap another to combine them"
                : "Drag one suggestion onto another to combine them"}</p>}
              {suggestionDrag?.active && <div aria-hidden="true" className="pointer-events-none fixed z-[100] max-w-72 rounded-xl border border-amber-300/60 bg-[#30271c] px-3 py-2 text-xs text-amber-50 shadow-xl"
                data-suggestion-drag-preview=""
                style={{ left: suggestionDrag.x + 12, top: suggestionDrag.y + 12 }}>
                {stripStoryMarkup(suggestions[suggestionDrag.sourceIndex] ?? "")}
              </div>}
            </section>}
            </div>
          </div>
        </footer>
      </>}

      {session && <WorldMusicPanel key={`${session.id}-music`} session={session} open={showMusic}
        generating={activeMusicStatus?.generating ?? {}} error={activeMusicStatus?.error} musicModel={settings.models.musicModel}
        onGenerate={() => void generateWorldThemes()} onMissingAsset={removeMissingMusicTheme}
        onClose={() => setShowMusic(false)} />}
      {journal && session && <SideDrawer session={session} focusCharacterId={journal.characterId} focusInventory={journal.focusInventory} initialTab={journal.tab}
        turnaroundPending={(characterId) => turnaroundPendingKeys.includes(turnaroundGenerationKey(session.id, characterId))}
        locked={mutationLocked || campaigns.unavailable} showHiddenTruth={gmMode}
        onClose={() => setJournal(null)} savePortrait={savePortrait} generateTurnarounds={generateTurnarounds} />}
      {session && shiftPrompt?.sessionId === session.id && <ConversationShiftDialog session={session} action={shiftPrompt.action} shift={shiftPrompt.shift}
        onConfirm={() => { setShiftPrompt(null); void send(shiftPrompt.action, false, session.id, shiftPrompt); }}
        onDecline={() => {
          rememberDeclinedConversation(session.id, shiftPrompt.shift);
          setShiftPrompt(null);
          void send(shiftPrompt.action, false, session.id, { baked: shiftPrompt.baked, shift: null });
        }}
        onCancel={() => { setShiftPrompt(null); updateInput(shiftPrompt.action, session.id); composerInput.current?.focus(); }} />}
      {session && leaveDialoguePromptId === session.id && session.activeDialogue && <ConversationShiftDialog
        session={session} action="" shift={{ joining: [], leaving: [], ends: true }}
        titleOverride="Leave the conversation?" confirmLabel="Leave" declineLabel="Keep talking" cancelLabel={null}
        onConfirm={() => { setLeaveDialoguePromptId(null); void leaveDialogue(); }}
        onDecline={() => setLeaveDialoguePromptId(null)} onCancel={() => setLeaveDialoguePromptId(null)} />}
      {deletedCampaigns.length > 0 && <div className="undo-toasts">
        {deletedCampaigns.map(({ id, title }) => <UndoDeleteToast key={id} title={title} onUndo={() => forgetDeletedCampaign(id)}
          onExpire={() => {
            if (!removeSession(id)) return false;
            forgetDeletedCampaign(id);
            return true;
          }} />)}
      </div>}
      {showFeedback && <FeedbackPanel session={session} onClose={() => setShowFeedback(false)} />}
      {session && showGmChat && <GmChatPanel key={`${session.id}-gm-chat`} session={session} hasKey={Boolean(settings.apiKey)} initialView={gmChatView}
        onClose={() => setShowGmChat(false)} onAsk={sendGmQuestion} onRemoveTweaks={removeGameTweaks}
        onChangeDifficulty={(difficulty) => {
          update(session.id)((current) => ({ ...current, difficulty }));
        }}
        onTweakSheet={async (instruction) => {
          const latest = read(session.id) ?? session;
          if (!settings.apiKey || !latest.playerMechanics) throw new Error("Sheet revision unavailable.");
          const proposal = await deriveCharacterSheet({
            apiKey: settings.apiKey, model: settings.models.mechanicsModel, thinkingLevel: settings.models.mechanicsThinking,
            worldPrompt: latest.worldPrompt, characterPrompt: latest.characterPrompt,
            properties: latest.playerProperties ?? {}, difficulty: latest.difficulty,
            currentSheet: { mechanics: latest.playerMechanics }, tweakRequest: instruction,
            onGenerationCost: generationCostReporter(session.id, session.turnCount),
          });
          const updated = update(session.id)((current) => current.playerMechanics ? {
            ...current,
            playerMechanics: {
              ...proposal.mechanics,
              growthLog: current.playerMechanics.growthLog,
              progress: current.playerMechanics.progress,
              ...(current.playerMechanics.growthRejections?.length ? { growthRejections: current.playerMechanics.growthRejections } : {}),
            },
          } : null);
          if (!updated) throw new Error("Campaign no longer exists.");
        }} />}
      {session && renamingCampaign && <RenameCampaignDialog title={session.title} onSave={renameCampaign} onClose={() => setRenamingCampaign(false)} />}
      {session?.pendingDiceCheck && !session.activeDialogue && <DiceCheckDialog session={session} streaming={Boolean(activeStream)} ui={settings.ui}
        busy={operation === "turn"} failure={notice} onConfirm={() => void confirmDice()} onCancel={cancelDice} />}
      {session && diceReveal?.sessionId === session.id && <DiceRollReveal key={diceReveal.plan.id} reveal={diceReveal} onDone={() => setDiceReveal(null)} />}
      {gmMode && latestGm && editTurnId === latestGm.id && <EditTurnDialog key={latestGm.id} message={latestGm}
        onClose={() => setEditTurnId(null)} onSave={(draft) => saveTurnEdit(latestGm, draft)} />}
      {gmMode && editInputMessageId && (() => {
        const playerMessage = session?.activeMessages.find((message) => message.id === editInputMessageId);
        return playerMessage ? <EditInputDialog key={playerMessage.id} message={playerMessage}
          onClose={() => setEditInputMessageId(null)} onSave={(text) => saveInputEdit(playerMessage, text)} /> : null;
      })()}
      {showSettings && <SettingsModal apiKey={settings.apiKey} models={settings.models} ui={settings.ui} onClose={() => setShowSettings(false)}
        driveBackup={PLAYTEST || campaigns.unavailable ? undefined : <DriveBackupPanel readSessions={loadSessions} apiKey={settings.apiKey} disabled={mutationLocked || campaigns.unavailable}
          onSynced={applySyncedSessions} onApiKey={saveSyncedApiKey} onSyncBusyChange={(busy) => driveSyncBusyStore.write(busy)} syncBlockReason={driveSyncBlockReason} />}
        onSave={(apiKey, models, ui) => {
          saveModelConfig(models);
          saveUiConfig(ui);
          saveApiKey(apiKey || null);
          setSettings({ apiKey, models, ui, unavailable: false });
          setShowSettings(false);
        }} />}
      {settings.unavailable && !showSettings && <p role="status" className="px-5 pb-2 text-center text-xs text-stone-400">
        Saved settings could not be loaded. Open Settings to update them.
      </p>}
    </div>
  );
}
