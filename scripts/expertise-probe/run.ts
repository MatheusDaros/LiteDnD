// Live probe: does sheet expertise change planned odds? Trained vs untrained
// character attempting the same element in the same situation must not share numbers.
import { planDiceCheck } from "../../src/lib/geminiClient";
import type { GameSession } from "../../src/lib/types";
import { normalizePlayerMechanics } from "../../src/lib/dice";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

function makeSession(skills: { label: string; ability: "wis" }[]): GameSession {
  const session = benchmarkSession("small");
  session.playerMechanics = normalizePlayerMechanics({
    abilityScores: { str: 10, dex: 12, con: 11, int: 12, wis: 13, cha: 10 },
    proficiencyBonus: 2, skills, feats: [], growthLog: [], progress: [],
    powerSummary: skills.length ? "a trained field medic" : "an untrained traveler",
  }, "normal", "progressed").mechanics;
  return session;
}

async function main() {
  const trained = makeSession([{ label: "field medicine", ability: "wis" }]);
  const untrained = makeSession([]);
  const input = "I clean and stitch the wound properly.";
  const gate = { secret: false, savingThrow: false, passive: false };
  for (let i = 0; i < 3; i++) {
    const [t, u] = await Promise.all([
      planDiceCheck({ apiKey: apiKey as string, model: "gemini-3.5-flash-lite", session: trained, playerInput: input, turnNumber: 1, gate }),
      planDiceCheck({ apiKey: apiKey as string, model: "gemini-3.5-flash-lite", session: untrained, playerInput: input, turnNumber: 1, gate }),
    ]);
    const tc = t.components[0], uc = u.components[0];
    console.log(`run ${i + 1}: trained DC${tc.difficultyClass} ${tc.advantage} mod${tc.situationalModifier} skill=${tc.skill ?? "-"} | untrained DC${uc.difficultyClass} ${uc.advantage} mod${uc.situationalModifier} skill=${uc.skill ?? "-"}`);
    const differs = tc.difficultyClass !== uc.difficultyClass || tc.advantage !== uc.advantage || tc.situationalModifier !== uc.situationalModifier;
    console.log(`  ${differs ? "PASS odds differ" : "FAIL identical odds"}`);
  }
}
main().catch((e) => { console.error("PROBE FAILED:", e.message ?? e); process.exit(1); });
