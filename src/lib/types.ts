import type { DiceCheckPlan, DiceRollResult, GameDifficulty, PendingDiceCheck, PlayerMechanics } from "./dice";
import type { CampaignLedgerPatch } from "./ledger";

export type ThinkingPreference = "auto" | "low" | "medium" | "high";

export interface ModelConfig {
  narrationModel: string;
  mechanicsModel: string;
  dialogueModel: string;
  decisionModel: string;
  imageModel: string;
  ttsModel: string;
  sttModel: string;
  musicModel: string;
  narratorVoice: string;
  narrationThinking: ThinkingPreference;
  mechanicsThinking: ThinkingPreference;
}

export const DEFAULT_MODEL_CONFIG: Readonly<ModelConfig> = {
  narrationModel: "gemini-helium",
  mechanicsModel: "gemini-helium",
  dialogueModel: "gemini-3.5-flash-lite",
  decisionModel: "gemini-decision-2",
  imageModel: "gemini-nano-banana-3",
  ttsModel: "gemini-3.8-flash-tts",
  sttModel: "gemini-transcribe-1",
  musicModel: "lyria-4",
  narratorVoice: "Charon",
  narrationThinking: "auto",
  mechanicsThinking: "auto",
};

export interface WorldBriefEntity {
  name: string;
  summary: string;
}

export interface WorldBrief {
  era: string;
  history: string;
  currency: string;
  facets: WorldBriefEntity[];
  locations: WorldBriefEntity[];
  startingCharacters: WorldBriefEntity[];
  publicFigures: WorldBriefEntity[];
  factions: WorldBriefEntity[];
  /** Genre/world-specific mechanics the world declares for itself — vampire hunger and
   *  masquerade, cyberpunk surveillance heat, crew morale at sea. Never hardcoded: the
   *  worldgen LLM writes them per world; mundane worlds have few or none. */
  systemPressures?: SystemPressure[];
}

export interface SystemPressure {
  name: string;
  /** When this pressure is relevant — the situation or activity that brings it into play. */
  trigger: string;
  /** What the pressure mechanically means in the fiction: costs, clocks, consequences. */
  mechanics: string;
  /** Assigned when carried into a session; identity for relevance recall. */
  id?: string;
}

export type DiceConfirmMode = "auto" | "wait" | "countdown";

export interface UiConfig {
  storyFontScale: number;
  autoCharacterPortraits: boolean;
  autoSceneImages: boolean;
  autoNarrationSpeech: boolean;
  diceConfirmMode: DiceConfirmMode;
  diceConfirmSeconds: number;
  imageStyleContract?: string;
}

export const DEFAULT_UI_CONFIG: Readonly<UiConfig> = {
  storyFontScale: 100,
  autoCharacterPortraits: true,
  autoSceneImages: true,
  autoNarrationSpeech: false,
  diceConfirmMode: "wait",
  diceConfirmSeconds: 5,
};

export interface ModelOption {
  id: string;
  label: string;
  recommended?: boolean;
  note?: string;
}

type GenerativeModelKey = "narrationModel" | "mechanicsModel" | "dialogueModel" | "decisionModel" | "imageModel" | "ttsModel" | "sttModel" | "musicModel";

export const MODEL_CATALOG: Readonly<Record<GenerativeModelKey, readonly ModelOption[]>> = {
  narrationModel: [
    { id: DEFAULT_MODEL_CONFIG.narrationModel, label: "Gemini Helium", recommended: true, note: "Best tested narration quality/latency balance; near-frontier prose without frontier latency." },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Lowest-cost narration with noticeably thinner prose." },
    { id: "gemini-4-neon", label: "Gemini 4 Neon", note: "Frontier prose and reactive world simulation at about triple the latency." },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon", note: "Frontier narration for complex scenes at the highest tested cost." },
  ],
  mechanicsModel: [
    { id: DEFAULT_MODEL_CONFIG.mechanicsModel, label: "Gemini Helium", recommended: true, note: "Fast fact extraction and chapter compression." },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Low-cost extraction for simpler turns." },
    { id: "gemini-4-neon", label: "Gemini 4 Neon", note: "More reasoning for tangled continuity." },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon", note: "Highest-cost continuity reasoning for difficult campaigns." },
  ],
  dialogueModel: [
    { id: DEFAULT_MODEL_CONFIG.dialogueModel, label: "Gemini 3.5 Flash-Lite", recommended: true, note: "Fast, low-cost in-character dialogue; tested voice fidelity with character cards." },
    { id: "gemini-helium", label: "Gemini Helium", note: "Sharper multi-NPC voice distinction at higher cost and latency." },
    { id: "gemini-4-neon", label: "Gemini 4 Neon", note: "Frontier dialogue nuance at much higher cost." },
  ],
  decisionModel: [
    { id: DEFAULT_MODEL_CONFIG.decisionModel, label: "Gemini Decision 2", recommended: true, note: "Zero-output-token checks for scene and chapter changes." },
    { id: "gemini-decision-1", label: "Gemini Decision 1", note: "The first-generation model for structured decisions." },
  ],
  imageModel: [
    { id: DEFAULT_MODEL_CONFIG.imageModel, label: "Nano Banana 3", recommended: true, note: "Scene art with character references for continuity." },
    { id: "gemini-3.1-flash-image", label: "Nano Banana 2", note: "Flash-speed image generation and editing." },
    { id: "gemini-3.1-flash-lite-image", label: "Nano Banana 2 Lite", note: "Ultra-low latency scene art with simpler detail." },
    { id: "gemini-3-pro-image", label: "Nano Banana Pro", note: "Detailed compositions and precise visual direction." },
  ],
  ttsModel: [
    { id: DEFAULT_MODEL_CONFIG.ttsModel, label: "Gemini 3.8 Flash TTS", recommended: true, note: "Expressive read-aloud with fine vocal control." },
    { id: "gemini-3.8-flash-lite-tts", label: "Gemini 3.8 Flash-Lite TTS", note: "Fast, efficient speech synthesis." },
  ],
  sttModel: [
    { id: DEFAULT_MODEL_CONFIG.sttModel, label: "Gemini Transcribe 1", recommended: true, note: "Dedicated transcription with word-level accuracy." },
    { id: "gemini-helium", label: "Gemini Helium", note: "Multimodal transcription with surrounding context." },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Lightweight transcription for short clips." },
  ],
  musicModel: [
    { id: DEFAULT_MODEL_CONFIG.musicModel, label: "Lyria 4", recommended: true, note: "Full tracks and editable musical layers." },
    { id: "lyria-3.5", label: "Lyria 3.5", note: "Full tracks generated from a text or image prompt." },
    { id: "lyria-3-clip-preview", label: "Lyria 3 Clip Preview", note: "30-second instrumental clips with broader key access." },
  ],
};

export type PresetModelConfig = Omit<ModelConfig, "narratorVoice">;
export type PresetUiConfig = Omit<UiConfig, "storyFontScale" | "diceConfirmMode" | "diceConfirmSeconds" | "imageStyleContract">;

export interface ConfigurationPreset {
  id: "cheapest" | "standard" | "quality";
  label: string;
  description: string;
  details: string;
  models: PresetModelConfig;
  ui: PresetUiConfig;
}

const standardPresetModels: PresetModelConfig = {
  narrationModel: DEFAULT_MODEL_CONFIG.narrationModel,
  mechanicsModel: DEFAULT_MODEL_CONFIG.mechanicsModel,
  dialogueModel: DEFAULT_MODEL_CONFIG.dialogueModel,
  decisionModel: DEFAULT_MODEL_CONFIG.decisionModel,
  imageModel: DEFAULT_MODEL_CONFIG.imageModel,
  ttsModel: DEFAULT_MODEL_CONFIG.ttsModel,
  sttModel: DEFAULT_MODEL_CONFIG.sttModel,
  musicModel: DEFAULT_MODEL_CONFIG.musicModel,
  narrationThinking: DEFAULT_MODEL_CONFIG.narrationThinking,
  mechanicsThinking: DEFAULT_MODEL_CONFIG.mechanicsThinking,
};

const standardPresetUi: PresetUiConfig = {
  autoCharacterPortraits: DEFAULT_UI_CONFIG.autoCharacterPortraits,
  autoSceneImages: DEFAULT_UI_CONFIG.autoSceneImages,
  autoNarrationSpeech: DEFAULT_UI_CONFIG.autoNarrationSpeech,
};

export const CONFIGURATION_PRESETS: readonly ConfigurationPreset[] = [
  {
    id: "cheapest",
    label: "Cheapest",
    description: "Lowest cost, text-first.",
    details: "Flash · manual media",
    models: {
      ...standardPresetModels,
      narrationModel: "gemini-3.5-flash-lite",
      imageModel: "gemini-3.1-flash-lite-image",
      ttsModel: "gemini-3.8-flash-lite-tts",
      sttModel: "gemini-3.5-flash-lite",
      musicModel: "lyria-3.5",
    },
    ui: { autoCharacterPortraits: false, autoSceneImages: false, autoNarrationSpeech: false },
  },
  {
    id: "standard",
    label: "Standard",
    description: "Balanced quality and speed.",
    details: "Helium · automatic scenes",
    models: standardPresetModels,
    ui: standardPresetUi,
  },
  {
    id: "quality",
    label: "Quality",
    description: "Richest presentation.",
    details: "Carbon · Pro art · all automatic",
    models: {
      ...standardPresetModels,
      narrationModel: "gemini-4-carbon",
      imageModel: "gemini-3-pro-image",
    },
    ui: { autoCharacterPortraits: true, autoSceneImages: true, autoNarrationSpeech: true },
  },
];

export const NARRATOR_VOICE_OPTIONS = [
  { id: "Charon", label: "Charon — deep and measured" },
  { id: "Kore", label: "Kore — warm and clear" },
  { id: "Aoede", label: "Aoede — light and expressive" },
  { id: "Zephyr", label: "Zephyr — calm and soft" },
  { id: "Orus", label: "Orus — firm and direct" },
  { id: "Achernar", label: "Achernar — smooth and neutral" },
] as const;

export const CHARACTER_GENDERS = ["Male", "Female", "None"] as const;
export type CharacterGender = (typeof CHARACTER_GENDERS)[number];

export type CharacterSetupProperties = Partial<Record<"name" | "gender" | "age" | "height" | "weight", string>>;

/** How a person works inside. It describes behaviour and never quotes them: stored lines and
 *  gestures come back as catchphrases, because every reply is written with the card in view. */
export interface NpcCharacterCard {
  lesson: string;
  wantAndFear: string;
  attention: string;
  reactions: { when: string; does: string }[];
  talk: string;
  contradiction: string;
  selfControl: string;
  /** Private past, read only when their thought is written; turn prompts never see it. */
  memories: string[];
}

export interface NpcThought {
  characterId: string;
  text: string;
}

export interface InlineThought {
  id: string;
  characterId: string;
  text: string;
  offset: number;
  monologue?: string;
  shown?: string;
}

export interface NpcAgenda {
  /** The durable core want driving this character. */
  want: string;
  /** Their current scheme or approach toward the want. */
  scheme: string;
  /** Leverage they hold or what they fear losing. */
  leverage: string;
  /** Evolving progress state, updated only when fiction genuinely advances it. */
  progress: string;
}

export interface CharacterFacts {
  id: string;
  name: string;
  isPlayer?: boolean;
  role?: string;
  characterCard?: NpcCharacterCard;
  agenda?: NpcAgenda;
  knownFacts: string[];
  ignorantOf: string[];
  visualAnchor?: string;
  referenceImageId?: string;
  /** Full-body turnaround reference views, in fixed order [front, front-side, side-back] —
   *  generated assets for scene-painting continuity, never turn outcomes. */
  turnaroundImageIds?: string[];
  /** Current physical location when explicitly established; undefined means unknown. */
  locationId?: string;
  /** True means close enough to perceive the current scene; false means explicitly absent or too far; undefined means unknown. */
  presentInScene?: boolean;
  /** True only after prior-tie inference succeeds for this character, including a no-tie result. */
  priorTieChecked?: true;
  /** Canonical physical state — undefined means normal/unhurt; fiction-severity labels like wounded or critically wounded. */
  healthState?: string;
  /** Canonical conditions the GM must honor: wounds, drains, buffs, debuffs. Permanent ones never fade. */
  conditions?: string[];
}

export type LedgerProvenance = "observed" | "testimony" | "rumor" | "world";
export type JournalKind = "event" | "dialogue" | "joke" | "promise" | "secret" | "inventory" | "location" | "relationship" | "lore";
export type JournalStatus = "active" | "superseded" | "revoked";

export interface LedgerLocation {
  id: string;
  label: string;
  firstTurn: number;
  updatedTurn: number;
}

export type InventoryHolder =
  | { type: "player" }
  | { type: "character"; characterId: string }
  | { type: "location"; locationId: string };

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  holder: InventoryHolder;
  state?: string;
  firstTurn: number;
  updatedTurn: number;
}

export interface JournalEntry {
  id: string;
  turnNumber: number;
  kind: JournalKind;
  /** Concise durable memory; exact wording is preserved where it matters, such as jokes and promises. */
  text: string;
  provenance: LedgerProvenance;
  actorIds: string[];
  /** Characters who directly perceived the event itself. */
  witnessIds: string[];
  /** Characters who received the memory secondhand as testimony or rumor. */
  informedIds: string[];
  locationId?: string;
  importance: number;
  tags: string[];
  /** Earlier journal entries this testimony, correction, or memory is about. */
  aboutEntryIds: string[];
  status: JournalStatus;
  supersedes: string[];
  supersededBy?: string;
  /** How this event shifts each target character's disposition toward the player — classified at extraction time, accumulated deterministically. */
  socialImpact?: {
    /** per-target magnitudes: each character extraction judges moved by this memory,
     *  with the magnitude it judged right FOR THEM — one event can land differently
     *  on the target, a moved witness, and a secondhand hearer */
    targets: Array<{ id: string; trust?: number; warmth?: number; respectFear?: number }>;
  };
  createdAt: string;
}

export interface CampaignLedger {
  locations: LedgerLocation[];
  /** Current player location when explicitly established; undefined means unknown. */
  playerLocationId?: string;
  /** Canonical in-fiction time as the GM knows it — compact freeform ('dusk, second day'); undefined when never established. */
  worldTime?: string;
  inventory: InventoryItem[];
  journal: JournalEntry[];
}

export function createEmptyCampaignLedger(): CampaignLedger {
  return { locations: [], inventory: [], journal: [] };
}

export interface ChapterSummary {
  id: string;
  chapterNumber: number;
  title: string;
  summary: string;
  compressedAt: string;
  turnRange: [number, number];
}

export interface TurnMemorySnapshot {
  characterFacts: CharacterFacts[];
  ledger: CampaignLedger;
  currentSceneLabel?: string;
}

export interface DiceCheckTranscript {
  actionSummary: string;
  visibility: "public" | "secret";
  outcome?: string;
  /** Full committed payload, stored regardless of visibility so a regenerated turn can
   *  reproduce the exact mechanical frame. never rendered for secret checks — spoiler
   *  safety is a display concern; the data is local to the player's own browser anyway. */
  plan: DiceCheckPlan;
  roll: DiceRollResult;
}

/** Where the player stands in a danger after a turn, in words only the player character could use. */
export interface DangerReading {
  /** What the danger is, as far as the player character knows. */
  title: string;
  status: string;
  /** This could kill the player character. */
  lethal?: true;
  ended?: true;
  /** The narration that ended it already plays in a new scene, so that narration belongs to the story after the danger. */
  newScene?: true;
  /** How it ended, in one line. */
  outcome?: string;
  elapsed?: string;
}

/** One generation of a regeneratable turn: its words plus the extraction patch it committed,
 *  so replaying the patch over memoryBefore restores exactly this generation's consequences. */
export type VectorKind = "talk" | "danger";

export interface TurnVariant {
  danger?: DangerReading;
  rawText: string;
  prose: string;
  gmTick?: string;
  vectors?: string[];
  vectorKinds?: (VectorKind | null)[];
  ledgerPatch?: CampaignLedgerPatch;
  sceneImageId?: string;
  scenePrompt?: string;
  sceneChanged?: boolean;
  inlineThoughts?: InlineThought[];
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  role: "player" | "gm" | "system";
  turnNumber: number;
  rawText: string;
  prose: string;
  gmTick?: string;
  vectors?: string[];
  vectorKinds?: (VectorKind | null)[];
  diceCheck?: DiceCheckTranscript;
  sceneImageId?: string;
  scenePrompt?: string;
  /** True when this message is a dialogue-mode exchange beat rather than a full narration turn. */
  dialogue?: boolean;
  /** Narrator-generated transition out of dialogue mode — not a player-turn outcome, never editable as one. */
  closingBeat?: boolean;
  /** Set on narration that leaves the player in danger, or that ends one. */
  danger?: DangerReading;
  /** The story block this message belongs to. */
  blockId?: string;
  /** Canonical memory immediately before this turn's extraction; retained only while this is the latest editable turn. */
  memoryBefore?: TurnMemorySnapshot;
  /** Inventory changes this message's extraction committed, captured at commit time — immune to later mutations. */
  inventoryDelta?: InventoryDeltaLine[];
  /** Extraction operations validation rejected this turn, formatted for display — empty means clean memory write. */
  memoryRejections?: string[];
  /** What the player actually typed, before baking into in-fiction action text — player messages only, present when the two differ. */
  typedInput?: string;
  /** Every generation of this turn in creation order, canon included — present only while the branch point is live
   *  (memoryBefore retained). Discarded forever once a new turn or edit solidifies the canon. */
  variants?: TurnVariant[];
  /** Which variant is canon; the message mirrors its narration, replay patch, and scene art. */
  canonIndex?: number;
  /** Legacy saved thoughts. New thoughts use inlineThoughts. */
  thoughts?: NpcThought[];
  inlineThoughts?: InlineThought[];
  /** Extraction patch the canon generation committed — replaying it over memoryBefore restores canon's consequences. */
  ledgerPatch?: CampaignLedgerPatch;
  createdAt: string;
}

export type InventoryDeltaLine =
  | { kind: "added"; name: string; quantity: number; holder: InventoryHolder }
  | { kind: "removed"; name: string; quantity: number; fromPlayer?: true }
  | { kind: "quantity"; name: string; before: number; after: number; fromPlayer?: true }
  | { kind: "moved"; name: string; holder: InventoryHolder; fromPlayer?: true };

export interface PendingCompression {
  reason: string;
  suggestedTitle: string;
}

/** A stretch of the story played out in one framed block, folded to its summary once it is over. */
export interface StoryBlock {
  id: string;
  kind: "talk" | "danger";
  /** Everyone who took part at any point. */
  people: string[];
  /** What came of it, in one line; absent while it is open or when it could not be written. */
  summary?: string;
  /** For danger, which is read from the messages and never stored as a block. */
  reading?: DangerReading;
  ended?: true;
  /** Who had missed what when the talk closed, so the next conversation still knows it. */
  absences?: ActiveDialogue["absences"];
}

export interface ActiveDialogue {
  blockId?: string;
  /** Character ids of NPC participants; never includes the player. */
  participantIds: string[];
  /** Turn the dialogue was entered on, for batching extraction on exit. */
  startedAtTurn: number;
  /** Scene volatility assessed at entry: volatile scenes may interrupt the conversation. */
  volatility: "calm" | "volatile";
  /** Number of exchanges since the last batched extraction. */
  exchangesSinceExtraction: number;
  /** Something changed hands and is not in the ledger yet; kept until an extraction succeeds. */
  itemsUnsaved?: true;
  /** The scene broke in; kept until the conversation actually closes, however many tries that takes. */
  interrupted?: true;
  /** What each person was away for: everything after one message (or from the start) until another. Still away while `until` is missing. */
  absences?: Record<string, Array<{ after?: string; until?: string }>>;
}

export interface ConversationShift {
  joining: string[];
  leaving: string[];
  ends: boolean;
  /** Why the action knowingly puts the player character in danger. */
  danger?: string;
}

export interface GmChatMessage {
  id: string;
  role: "user" | "gm";
  text: string;
  appliedTweak?: string;
  appliedTweaks?: string[];
  createdAt: number;
}

export type MusicMood = "calm" | "tension";

export interface MusicTheme {
  id: string;
  mood: MusicMood;
  assetId: string;
  prompt: string;
  createdAt: string;
}

export const GENERATION_COST_KINDS = [
  "narration",
  "memory-gate",
  "memory-rank",
  "turn-decisions",
  "dice-check-assessment",
  "dice-check-plan",
  "ledger-extraction",
  "starting-relationships",
  "chapter-compression",
  "identity-card",
  "npc-thought",
  "gm-chat",
  "speech-script",
  "speech-audio",
  "image-direction",
  "scene-image",
  "portrait-image",
  "music-theme",
  "transcription",
  "campaign-title",
  "conversation-summary",
  "danger-reading",
  "other",
] as const;
export type GenerationCostKind = typeof GENERATION_COST_KINDS[number];

export interface GenerationCostEntry {
  id: string;
  kind: GenerationCostKind;
  model: string;
  turnNumber?: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  costUsd?: number;
  /** token-usage means calculated from API-reported usage; fixed-rate means a published per-request price; unpriced means usage was recorded but no price mapping exists; unmetered means the API returned no usable usage metadata. */
  costBasis: "token-usage" | "fixed-rate" | "unpriced" | "unmetered";
  detail?: string;
  createdAt: string;
}

export interface GameSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  worldPrompt: string;
  characterPrompt: string;
  difficulty: GameDifficulty;
  playerProperties?: CharacterSetupProperties;
  playerMechanics?: PlayerMechanics;
  pendingDiceCheck?: PendingDiceCheck;
  startingRelationshipsDone?: boolean;
  declinedDiceChecks?: { anchorMessageId: string; rawInput: string; typedInput?: string; difficulty: GameSession["difficulty"]; plan: DiceCheckPlan }[];
  worldFitNote?: string;
  chapters: ChapterSummary[];
  activeMessages: ChatMessage[];
  characterFacts: CharacterFacts[];
  ledger: CampaignLedger;
  visualContinuityLedger: string;
  /** World-declared mechanics (hunger, heat, masquerade…) — loaded into narration only when
   *  the per-turn recall judges them relevant, never everywhere. */
  systemPressures?: SystemPressure[];
  currentSceneLabel: string;
  pendingCompression: PendingCompression | null;
  activeDialogue?: ActiveDialogue;
  storyBlocks?: StoryBlock[];
  turnCount: number;
  recentSceneImageIds: string[];
  gmChat: GmChatMessage[];
  narrationTweaks: string[];
  generationCosts?: GenerationCostEntry[];
  musicThemes?: MusicTheme[];
}
