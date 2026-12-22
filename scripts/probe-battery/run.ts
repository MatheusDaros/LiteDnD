// Live probe battery: regression coverage for prompt/schema contracts that unit tests
// cannot see. Each check hits the real API once and asserts on semantic output.
// Run: env -u GOOGLE_API_KEY npx tsx scripts/probe-battery/run.ts   (needs GEMINI_API_KEY)
import { bakePlayerAction, extractLedgerUpdate, streamNarration } from "../../src/lib/geminiClient";
import { buildNarrationContext, WORLD_SIMULATION_SYSTEM_PROMPT } from "../../src/lib/prompts";
import { parseGmResponse } from "../../src/lib/parser";
import { applyLedgerPatch } from "../../src/lib/ledger";
import { benchmarkSession } from "../model-eval/fixtures";

const apiKey = process.env.GEMINI_API_KEY!;
const MECH = "gemini-3.5-flash-lite";
const NARR = "gemini-helium";

const results: { name: string; pass: boolean; evidence: string }[] = [];

async function check(name: string, fn: () => Promise<{ pass: boolean; evidence: string }>) {
  try {
    const { pass, evidence } = await fn();
    results.push({ name, pass, evidence });
    console.log(`${pass ? "PASS" : "FAIL"}  ${name}\n      ${evidence.replace(/\n/g, "\n      ")}`);
  } catch (error) {
    results.push({ name, pass: false, evidence: `threw: ${error instanceof Error ? error.message : error}` });
    console.log(`FAIL  ${name}\n      threw: ${error instanceof Error ? error.message : error}`);
  }
}

const vaneTurn = (narration: string, input: string) => async () => {
  const session = benchmarkSession("small");
  const patch = await extractLedgerUpdate({ apiKey, model: MECH, session, latestGmRaw: narration, playerInput: input });
  const vane = patch.characters?.find((c) => /vane/i.test(c.id) || /vane/i.test(c.name ?? ""));
  return { patch, vane };
};

void (async () => {
  await check("presence-conversation: speaking NPC extracted present", async () => {
    const probe = await vaneTurn(
      `<gm_tick>\nOutcome: Vane answers.\n</gm_tick>\n"Not here," Brother Vane breathes, glancing at the door. "The token you carry — I know who minted it. Ask quickly."`,
      "Who minted it?",
    )();
    const presence = probe.vane?.presence;
    return { pass: presence === "present", evidence: `vane presence: ${presence ?? "(omitted)"}` };
  });

  await check("presence-departed: speak-then-depart extracted absent", async () => {
    const probe = await vaneTurn(
      `<gm_tick>\nOutcome: the exchange completes.\n</gm_tick>\n"Tell no one," Brother Vane murmurs, pressing the token into your palm — and then he is gone through the archway, into the rain.`,
      "I take the token",
    )();
    const presence = probe.vane?.presence;
    return { pass: presence === "absent", evidence: `vane presence: ${presence ?? "(omitted)"}` };
  });

  await check("journal-enums: extraction output passes validation clean", async () => {
    const session = benchmarkSession("small");
    const patch = await extractLedgerUpdate({
      apiKey, model: MECH, session,
      latestGmRaw: `<gm_tick>\nOutcome: secrets shared.\n</gm_tick>\nTessa leans close and swears you to secrecy: the harbormaster takes payment in sunsigil coins, never paper.`,
      playerInput: "I ask Tessa what she knows about the harbormaster",
    });
    const applied = applyLedgerPatch({ characterFacts: session.characterFacts, ledger: session.ledger }, patch, session.turnCount + 1);
    return {
      pass: applied.rejected.length === 0,
      evidence: applied.rejected.length ? `rejections: ${applied.rejected.map((r) => `${r.section}[${r.index}] ${r.reason}`).join("; ")}` : `0 rejections across ${(patch.journal ?? []).length} journal entries`,
    };
  });

  await check("bake-no-scene-leak: objects in others' hands stay out of the declaration", async () => {
    const baked = await bakePlayerAction({
      apiKey, model: MECH, input: "I wait and watch the guard",
      characterName: "Wren",
      sceneExcerpt: "The guard shifts his weight, the lantern raised in his left hand throwing long shadows across the gate.",
    });
    const leak = /lantern/i.test(baked);
    return { pass: !leak, evidence: `baked: ${baked.slice(0, 160)}` };
  });

  await check("bake-suggestion-reference: 'the second one' expands to the actual action", async () => {
    const baked = await bakePlayerAction({
      apiKey, model: MECH, input: "the second one",
      characterName: "Wren",
      sceneExcerpt: "Piers spreads his hands. Bram Cole watches from the gate.",
      suggestedActions: [
        "Turn to the bolted door, lift the iron latch, and go out into the rain",
        "Break off from Piers and address Bram Cole directly before the guard decides to step in",
      ],
    });
    const expanded = /bram cole/i.test(baked) && !/the second one/i.test(baked);
    return { pass: expanded, evidence: `baked: ${baked.slice(0, 180)}` };
  });

  await check("vectors-freshness: departed NPC absent from end-of-turn suggestions", async () => {
    const session = benchmarkSession("small");
    const input = "I tell Vane I need to think, and watch him go.";
    const prompt = buildNarrationContext(session, input, false);
    let raw = "";
    raw = await streamNarration({
      apiKey, model: NARR, systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT, prompt, onChunk: () => undefined,
    });
    const parsed = parseGmResponse(raw);
    // a departed NPC may legitimately be *referenced* (asking others about them) —
    // the defect is vectors that treat them as present: direct interaction verbs with
    // the departed character as their object
    const proseDeparts = /vane/i.test(parsed.prose);
    const vectorsVane = parsed.vectors.filter((v) => /(?:tell|ask|show|give|confront|press|question|follow|stop|grab|warn)\s+(?:brother\s+)?vane\b/i.test(v));
    const pass = parsed.vectors.length >= 2 && vectorsVane.length === 0;
    return {
      pass,
      evidence: `vectors: ${parsed.vectors.length}, mentioning vane: ${vectorsVane.length}${proseDeparts ? "" : " (note: prose did not even mention Vane — inconclusive turn)"}\nvectors: ${parsed.vectors.join(" | ").slice(0, 220)}`,
    };
  });

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} passed${failed.length ? ` — FAILED: ${failed.map((f) => f.name).join(", ")}` : ""}`);
  process.exit(failed.length ? 1 : 0);
})();
