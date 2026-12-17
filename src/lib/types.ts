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
  sttModel: "gemini-4-hydrogen",
  musicModel: "lyria-4",
};

interface ModelOption {
  id: string;
  label: string;
  recommended?: boolean;
  note?: string;
}

export const MODEL_CATALOG: Readonly<Record<keyof ModelConfig, readonly ModelOption[]>> = {
  narrationModel: [
    { id: DEFAULT_MODEL_CONFIG.narrationModel, label: "Gemini 4 Neon", recommended: true },
    { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
    { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  ],
  mechanicsModel: [
    { id: DEFAULT_MODEL_CONFIG.mechanicsModel, label: "Gemini 4 Hydrogen", recommended: true },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-4-neon", label: "Gemini 4 Neon" },
  ],
  decisionModel: [
    { id: DEFAULT_MODEL_CONFIG.decisionModel, label: "Gemini Decision 2", recommended: true },
    { id: "gemini-decision-1", label: "Gemini Decision 1" },
  ],
  imageModel: [
    { id: DEFAULT_MODEL_CONFIG.imageModel, label: "Nano Banana 3", recommended: true },
    { id: "gemini-3.1-flash-image", label: "Nano Banana 2" },
    { id: "gemini-3-pro-image", label: "Nano Banana Pro" },
  ],
  voiceModel: [
    { id: DEFAULT_MODEL_CONFIG.voiceModel, label: "Gemini Live 1", recommended: true },
    { id: "gemini-live-duplex-1", label: "Gemini Live Duplex 1" },
    { id: "gemini-4-live", label: "Gemini 4 Live" },
    { id: "gemini-3.8-live", label: "Gemini 3.8 Live" },
  ],
  ttsModel: [
    { id: DEFAULT_MODEL_CONFIG.ttsModel, label: "Gemini 3.8 Flash TTS", recommended: true },
    { id: "gemini-3.8-flash-lite-tts", label: "Gemini 3.8 Flash-Lite TTS" },
    { id: "gemini-2.5-flash-preview-tts", label: "Gemini 2.5 Flash TTS (Preview)" },
    { id: "gemini-2.5-pro-preview-tts", label: "Gemini 2.5 Pro TTS (Preview)" },
  ],
  sttModel: [
    { id: DEFAULT_MODEL_CONFIG.sttModel, label: "Gemini 4 Hydrogen", recommended: true },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-transcribe-1", label: "Gemini Transcribe 1" },
    { id: "gemini-4-live-translate", label: "Gemini 4 Live Translate", note: "Live speech translation with a transcript." },
  ],
  musicModel: [
    { id: DEFAULT_MODEL_CONFIG.musicModel, label: "Lyria 4", recommended: true },
    { id: "lyria-3.5", label: "Lyria 3.5" },
  ],
};

export interface CharacterFacts {
  id: string;
  name: string;
  role?: string;
  knownFacts: string[];
  ignorantOf: string[];
  visualAnchor?: string;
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

export interface GameSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  worldPrompt: string;
  characterPrompt: string;
  chapters: ChapterSummary[];
  activeMessages: ChatMessage[];
  characterFacts: CharacterFacts[];
  visualContinuityLedger: string;
  currentSceneLabel: string;
  pendingCompression: PendingCompression | null;
  turnCount: number;
  recentSceneImageIds: string[];
}
