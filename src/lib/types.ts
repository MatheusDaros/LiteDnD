export interface ModelConfig {
  narrationModel: string;
  mechanicsModel: string;
  decisionModel: string;
  imageModel: string;
  voiceModel: string;
  ttsModel: string;
  sttModel: string;
  musicModel: string;
}

export const DEFAULT_MODEL_CONFIG: Readonly<ModelConfig> = {
  narrationModel: "gemini-4-neon",
  mechanicsModel: "gemini-4-hydrogen",
  decisionModel: "gemini-decision-2",
  imageModel: "gemini-nano-banana-3",
  voiceModel: "gemini-live-1",
  ttsModel: "gemini-3.8-flash-tts",
  sttModel: "gemini-transcribe-1",
  musicModel: "lyria-4",
};

export interface ModelOption {
  id: string;
  label: string;
  recommended?: boolean;
  note?: string;
}

export const MODEL_CATALOG: Readonly<Record<keyof ModelConfig, readonly ModelOption[]>> = {
  narrationModel: [
    { id: DEFAULT_MODEL_CONFIG.narrationModel, label: "Gemini 4 Neon", recommended: true, note: "Frontier prose and reactive world simulation." },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon", note: "Deep reasoning for complex scenes and long campaigns." },
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", note: "A faster, lower-cost storyteller." },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Quick responses for short, brisk turns." },
  ],
  mechanicsModel: [
    { id: DEFAULT_MODEL_CONFIG.mechanicsModel, label: "Gemini 4 Hydrogen", recommended: true, note: "Fast fact extraction and chapter compression." },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Low-cost extraction for simpler turns." },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Responsive summaries and structured turn updates." },
    { id: "gemini-4-neon", label: "Gemini 4 Neon", note: "More reasoning for tangled continuity." },
  ],
  decisionModel: [
    { id: DEFAULT_MODEL_CONFIG.decisionModel, label: "Gemini Decision 2", recommended: true, note: "Zero-output-token checks for scene and chapter changes." },
    { id: "gemini-decision-1", label: "Gemini Decision 1", note: "The first-generation model for structured decisions." },
  ],
  imageModel: [
    { id: DEFAULT_MODEL_CONFIG.imageModel, label: "Nano Banana 3", recommended: true, note: "Scene art with character references for continuity." },
    { id: "gemini-3.1-flash-image", label: "Nano Banana 2", note: "Flash-speed image generation and editing." },
    { id: "gemini-3-pro-image", label: "Nano Banana Pro", note: "Detailed compositions and precise visual direction." },
  ],
  voiceModel: [
    { id: DEFAULT_MODEL_CONFIG.voiceModel, label: "Gemini Live 1", recommended: true, note: "Expressive, real-time voice conversations." },
    { id: "gemini-live-duplex-1", label: "Gemini Live Duplex 1", note: "Two-way audio for overlapping conversation." },
    { id: "gemini-4-live", label: "Gemini 4 Live", note: "Real-time voice with Gemini 4 reasoning." },
    { id: "gemini-3.8-live", label: "Gemini 3.8 Live", note: "Low-latency audio-to-audio dialogue." },
  ],
  ttsModel: [
    { id: DEFAULT_MODEL_CONFIG.ttsModel, label: "Gemini 3.8 Flash TTS", recommended: true, note: "Expressive read-aloud with fine vocal control." },
    { id: "gemini-3.8-flash-lite-tts", label: "Gemini 3.8 Flash-Lite TTS", note: "Fast, efficient speech synthesis." },
    { id: "gemini-2.5-flash-preview-tts", label: "Gemini 2.5 Flash TTS (Preview)", note: "Quick read-aloud from the 2.5 preview family." },
    { id: "gemini-2.5-pro-preview-tts", label: "Gemini 2.5 Pro TTS (Preview)", note: "Studio-style delivery and detailed prosody." },
  ],
  sttModel: [
    { id: DEFAULT_MODEL_CONFIG.sttModel, label: "Gemini Transcribe 1", recommended: true, note: "Dedicated transcription with word-level accuracy." },
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", note: "Multimodal transcription with surrounding context." },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", note: "Lightweight transcription for short clips." },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Fast audio-to-text with contextual prompting." },
    { id: "gemini-4-live-translate", label: "Gemini 4 Live Translate", note: "Live speech translation with a transcript." },
  ],
  musicModel: [
    { id: DEFAULT_MODEL_CONFIG.musicModel, label: "Lyria 4", recommended: true, note: "Full tracks and editable musical layers." },
    { id: "lyria-3.5", label: "Lyria 3.5", note: "Full tracks generated from a text or image prompt." },
    { id: "lyria-3-clip-preview", label: "Lyria 3 Clip Preview", note: "30-second instrumental clips with broader key access." },
  ],
};

export const CHARACTER_GENDERS = ["Male", "Female", "None"] as const;
export type CharacterGender = (typeof CHARACTER_GENDERS)[number];

export type CharacterSetupProperties = Partial<Record<"name" | "gender" | "age" | "height" | "weight", string>>;

export interface CharacterFacts {
  id: string;
  name: string;
  isPlayer?: boolean;
  role?: string;
  knownFacts: string[];
  ignorantOf: string[];
  visualAnchor?: string;
  referenceImageId?: string;
}

export interface ChapterSummary {
  id: string;
  chapterNumber: number;
  title: string;
  summary: string;
  compressedAt: string;
  turnRange: [number, number];
}

export interface ChatMessage {
  id: string;
  role: "player" | "gm" | "system";
  turnNumber: number;
  rawText: string;
  prose: string;
  gmTick?: string;
  vectors?: string[];
  sceneImageId?: string;
  scenePrompt?: string;
  createdAt: string;
}

export interface PendingCompression {
  reason: string;
  suggestedTitle: string;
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

export interface GameSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  worldPrompt: string;
  characterPrompt: string;
  playerProperties?: CharacterSetupProperties;
  worldFitNote?: string;
  chapters: ChapterSummary[];
  activeMessages: ChatMessage[];
  characterFacts: CharacterFacts[];
  visualContinuityLedger: string;
  currentSceneLabel: string;
  pendingCompression: PendingCompression | null;
  turnCount: number;
  recentSceneImageIds: string[];
  gmChat: GmChatMessage[];
  narrationTweaks: string[];
  musicThemes?: MusicTheme[];
}
