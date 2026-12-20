import { assessChapterGrowth } from "../src/lib/geminiClient";
import type { GameSession } from "../src/lib/types";
import { normalizePlayerMechanics } from "../src/lib/dice";
const apiKey = process.env.GEMINI_API_KEY!;
const now = new Date().toISOString();
const session = {
  id: "eval", title: "t", createdAt: now, updatedAt: now,
  worldPrompt: "modern city", characterPrompt: "Rook, ex-burglar turned gym rat", difficulty: "normal",
  playerMechanics: normalizePlayerMechanics({ abilityScores: { str: 10, dex: 14, con: 12, int: 13, wis: 11, cha: 12 }, proficiencyBonus: 2, skills: [], traits: [], growthLog: [], progress: [], powerSummary: "" }, "normal", "progressed").mechanics,
  chapters: [], activeMessages: [], characterFacts: [], ledger: { inventory: [], locations: [], journal: [], playerLocationId: "" } as never,
  visualContinuityLedger: "", currentSceneLabel: "gym", pendingCompression: null, turnCount: 8, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
} as unknown as GameSession;
const chapterText = "Rook spent weeks at the Ironworks gym, hauling weights every dawn until his arms burned. He sparred with the boxing coach twice. Later he sweet-talked the landlady into lowering his rent, charming her with stories.";
async function main() {
  const awards = await assessChapterGrowth({ apiKey, model: "gemini-3.5-flash-lite", thinkingLevel: "auto", session, chapterText } as never);
  console.log("awards:", JSON.stringify(awards, null, 1));
}
main().catch((error) => { console.error(error); process.exit(1); });
