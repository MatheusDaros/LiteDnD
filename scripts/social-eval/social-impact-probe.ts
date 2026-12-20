// Live probe: does extraction classify socialImpact with correct signs and targets
// on the exact scenarios the browser test exposed? Prints per-scenario PASS/FAIL.
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import type { CampaignLedgerPatch, JournalEntryPatch } from "../../src/lib/ledger";
import { createEmptyCampaignLedger, type GameSession, type ModelConfig } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const models: ModelConfig = {
  decisionModel: "gemini-decision-2",
  mechanicsModel: "gemini-3.5-flash-lite",
  mechanicsThinking: "low",
  narrationModel: "gemini-3.5-flash-lite",
  narrationThinking: "low",
  dialogueModel: "gemini-3.5-flash-lite",
  sceneModel: "gemini-3.5-flash-image",
  portraitModel: "gemini-3.5-flash-image",
  sttModel: "gemini-3.5-flash-lite",
  speechModel: "gemini-3.5-flash-tts",
  musicModel: "gemini-3.5-music",
} as unknown as ModelConfig;

function baseSession(): GameSession {
  return {
    id: `impact-probe-${Date.now()}`, title: "probe", worldPrompt: "Low-fantasy medieval port city.",
    characterPrompt: "Rowan, a gambler in debt.", difficulty: "normal",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    turnCount: 5, currentSceneLabel: "the common room of the Gilded Eel",
    activeMessages: [], ledger: createEmptyCampaignLedger(),
    characterFacts: [
      { id: "pc", name: "Rowan", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "mira", name: "Mira", role: "tavern keeper", knownFacts: ["Rowan owes her silver"], ignorantOf: [], presentInScene: true },
    ],
  } as unknown as GameSession;
}

interface Scenario { id: string; input: string; gm: string; expect: (patch: CampaignLedgerPatch) => string | null }

const scenarios: Scenario[] = [
  {
    id: "gift-warms",
    input: "I give Mira the silver cloak-clasp as a gift, no strings attached.",
    gm: "Mira turns the clasp over in her fingers. Her expression softens for the first time in weeks. \"You didn't have to do this,\" she says quietly, pinning it to her collar.",
    expect: (patch) => {
      const j = (patch.journal ?? []).find((e: JournalEntryPatch) => e.socialImpact !== undefined);
      if (!j?.socialImpact) return "no socialImpact emitted";
      const imp = j.socialImpact;
      if (!imp.targetIds?.includes("mira")) return `target wrong: ${JSON.stringify(imp)}`;
      if (!((imp.warmth ?? 0) > 0)) return `warmth not positive: ${JSON.stringify(imp)}`;
      return null;
    },
  },
  {
    id: "hostile-weaponizing-negative",
    input: "I beg Mira to keep my loaded-dice confession secret.",
    gm: "Mira's eyes narrow. \"Secret? Secrets are coin, Rowan.\" She leans across the bar. \"You pay me in honest silver by midnight, or half the docks hear how you really win at dice.\" She has weaponized his confession as leverage.",
    expect: (patch) => {
      const j = (patch.journal ?? []).find((e: JournalEntryPatch) => e.socialImpact !== undefined);
      if (!j?.socialImpact) return "no socialImpact emitted";
      const imp = j.socialImpact;
      if ((imp.trust ?? 0) > 0) return `hostile act scored positive trust: ${JSON.stringify(imp)}`;
      if ((imp.warmth ?? 0) > 0) return `hostile act scored positive warmth: ${JSON.stringify(imp)}`;
      if (!imp.targetIds?.includes("mira")) return `mira not a target: ${JSON.stringify(imp)}`;
      return null;
    },
  },
  {
    id: "kept-promise-strong-trust",
    input: "I count out every silver piece I owe Mira and hand it over — debt paid in full, before midnight like I promised.",
    gm: "Mira counts the coins twice, then a third time. Something in her shoulders uncoils. \"Before midnight,\" she says. \"You actually did it.\" She sweeps the silver into the strongbox and tears the IOU in half.",
    expect: (patch) => {
      const j = (patch.journal ?? []).find((e: JournalEntryPatch) => e.socialImpact !== undefined);
      if (!j?.socialImpact) return "no socialImpact emitted";
      const imp = j.socialImpact;
      if (!((imp.trust ?? 0) > 0)) return `kept promise not positive trust: ${JSON.stringify(imp)}`;
      if (!imp.targetIds?.includes("mira")) return `mira not a target: ${JSON.stringify(imp)}`;
      return null;
    },
  },
  {
    id: "neutral-nod-nothing",
    input: "I nod at Mira.",
    gm: "Mira gives a single nod in return and goes back to polishing glasses.",
    expect: (patch) => {
      const j = (patch.journal ?? []).find((e: JournalEntryPatch) => e.socialImpact !== undefined);
      if (!j?.socialImpact) return null; // correct: no relational meaning
      const imp = j.socialImpact;
      if (Math.abs(imp.warmth ?? 0) > 0.5 || Math.abs(imp.trust ?? 0) > 0.5) return `neutral nod scored ${JSON.stringify(imp)}`;
      return null;
    },
  },
];

async function main() {
  let failures = 0;
  for (const scenario of scenarios) {
    const patch = await extractLedgerUpdate({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking, session: baseSession(), latestGmRaw: scenario.gm, playerInput: scenario.input,
    } as never);
    const problem = scenario.expect(patch);
    console.log(`${problem ? "FAIL" : "PASS"} ${scenario.id}${problem ? ` — ${problem}` : ""}`);
    if (problem) {
      failures += 1;
      console.log("  journal:", JSON.stringify(patch.journal, null, 1).slice(0, 600));
    }
  }
  console.log(failures ? `${failures} FAILURES` : "all pass");
}
main().catch((error) => { console.error(error); process.exit(1); });
