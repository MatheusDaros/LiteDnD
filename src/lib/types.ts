export interface ModelConfig {
  narrationModel: string;
  mechanicsModel: string;
  decisionModel: string;
  imageModel: string;
}

export const DEFAULT_MODEL_CONFIG: Readonly<ModelConfig> = {
  narrationModel: "gemini-4-neon",
  mechanicsModel: "gemini-4-hydrogen",
  decisionModel: "gemini-decision-2",
  imageModel: "gemini-nano-banana-3",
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
