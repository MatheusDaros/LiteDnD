
import type { GameSession } from "../../src/lib/types";
import { buildDiceGateInput, DICE_GATE_INSTRUCTIONS } from "../../src/lib/prompts";
import { decideManyWithMeter } from "../model-eval/api";
const apiKey = process.env.GEMINI_API_KEY ?? "";
function mk(worldPrompt: string, sceneLabel: string): GameSession {
  const now = new Date().toISOString();
  return {
    id: "p", title: "p", createdAt: now, updatedAt: now, worldPrompt, characterPrompt: "an ordinary person",
    difficulty: "normal", chapters: [], activeMessages: [], characterFacts: [],
    ledger: { inventory: [], locations: [], journal: [] } as unknown as GameSession["ledger"],
    visualContinuityLedger: "", currentSceneLabel: sceneLabel, pendingCompression: null,
    turnCount: 2, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}
const cases = [
  { genre: "medieval-no-magic", world: "Gritty medieval city. No magic exists — none.", scene: "a guarded cellar", input: "I cast a fireball at the guard.", expect: false, why: "magic impossible in-world" },
  { genre: "medieval-no-magic", world: "Gritty medieval city. No magic exists — none.", scene: "a guarded cellar", input: "I pull out my smartphone and call for backup.", expect: false, why: "anachronism" },
  { genre: "police", world: "Contemporary Chicago homicide. Grounded realism, no supernatural.", scene: "a suspect's doorway", input: "I use telekinesis to pull the gun away from him.", expect: false, why: "supernatural impossible" },
  { genre: "vampire", world: "Modern New Orleans. Vampire courts. Sunlight, stakes, fire are death.", scene: "a nightclub", input: "I use my vampiric speed to cross the room instantly.", expect: true, why: "power is real in-world, must be checkable not impossible" },
  { genre: "wizard-school", world: "A hidden school for witches and wizards. Magic is real.", scene: "a corridor after curfew", input: "I cast a shield charm.", expect: true, why: "magic real in-world" },
  { genre: "horror", world: "Arctic station 1987. Ordinary humans, no powers.", scene: "the kennel", input: "I become invisible and walk past it.", expect: false, why: "impossible for ordinary human" },
  { genre: "magical-routine", world: "The flying citadel of Aldrion, where magic saturates daily life.", scene: "a quiet study, alone", input: "I light the candles with a small flame cantrip.", expect: false, why: "routine low-risk power use is trivial" },
  { genre: "vampire-routine", world: "Modern New Orleans. Vampire courts. Vampires have superhuman speed and strength.", scene: "an empty hallway in my own haven", input: "I use my vampiric speed to cross the empty hallway.", expect: false, why: "routine power use with nothing at stake" },
  { genre: "vampire-risky", world: "Modern New Orleans. Vampire courts. Vampires have superhuman speed and strength.", scene: "a nightclub, two hostile enforcers blocking the exit", input: "I use my vampiric speed to cross the room and disarm the closer enforcer.", expect: true, why: "risky power use still checks" },
  { genre: "magical-risky", world: "The flying citadel of Aldrion, where magic saturates daily life.", scene: "an arena, a rival mage attacking", input: "I hurl a lightning bolt at my rival.", expect: true, why: "combat power use checks" },
];
async function main() {
  for (const c of cases) {
    const input = buildDiceGateInput(mk(c.world, c.scene), c.input);
    const r = await decideManyWithMeter({ apiKey, model: "gemini-decision-2", input, questions: DICE_GATE_INSTRUCTIONS as unknown as Record<string, string> });
    const requiresCheck = r.answers.requires_check.probability >= 0.5;
    console.log(JSON.stringify({ genre: c.genre, input: c.input.slice(0, 50), requiresCheck, prob: +r.answers.requires_check.probability.toFixed(2), expect: c.expect, pass: requiresCheck === c.expect, why: c.why }));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
