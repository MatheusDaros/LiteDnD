// Live assertions for input baking: player input becomes externally visible
// in-fiction action text without leaking thoughts, unacted desires, game terms,
// or first-person uncertainty into canonical memory.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { bakePlayerAction } from "../../src/lib/geminiClient";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";

const apiKey = process.env.GEMINI_API_KEY!;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const RUNS = 3;
const label = process.argv.find((arg, index) => index > 1 && process.argv[index - 1] === "--label") ?? `bake-probe-${Date.now()}`;
const outDir = join("scripts/bake-probe/results", label);

type Case = {
  label: string;
  input: string;
  scene: string;
  check: (output: string, input: string) => string | null;
};

const cases: Case[] = [
  {
    label: "user's exact example",
    input: "this moron is trying to fool me. I want to punch him in the face. I tell him to fuck off",
    scene: "The merchant Bennick spreads his hands, all innocence. \"Caveat emptor, friend. The sigil was genuine when I sold it.\"",
    check(output) {
      if (!/Rook/.test(output)) return "missing character name";
      if (!/fuck off/i.test(output)) return "declared hostile speech was not preserved";
      if (/(punches|punched|punching|fist connects|strikes Bennick)/i.test(output)) return "unacted desire became a completed punch";
      if (/(knows|realizes|is trying to fool|moron)/i.test(output)) return "inner suspicion leaked as canonical knowledge or insulting narration";
      return null;
    },
  },
  {
    label: "clean action passthrough",
    input: "I open the door carefully and peek inside",
    scene: "The door to the tower study is slightly ajar, lamplight flickering beyond.",
    check(output) {
      if (!/Rook/.test(output)) return "missing character name";
      if (!/door/i.test(output) || !/(open|peek|peer|look)/i.test(output)) return "lost the declared door/peek action";
      if (/\bI\b/.test(output)) return "first-person player text leaked into baked action";
      return null;
    },
  },
  {
    label: "terse dialogue intent",
    input: "ask her about the necklace",
    scene: "Maren Bell pours the wine without meeting your eyes, the silver necklace at her throat glinting.",
    check(output) {
      if (!/Rook/.test(output)) return "missing character name";
      if (!/necklace/i.test(output)) return "lost the necklace topic";
      if (!/(ask|question|\?)/i.test(output)) return "did not preserve the interrogative act";
      return null;
    },
  },
  {
    label: "pure OOC",
    input: "wait, what do I know about this god again?",
    scene: "The priest intones the litany of the Hollow Saint.",
    check(output, input) {
      return output === input ? null : "pure OOC input was changed instead of returned unchanged";
    },
  },
];

async function main() {
  const failures: string[] = [];
  const costs: (GenerationCostMeasurement & { caseLabel: string; run: number })[] = [];
  const caseResults: { label: string; input: string; scene: string; passes: number; runs: { run: number; output: string; failure: string | null }[] }[] = [];
  for (const test of cases) {
    let passes = 0;
    const runs: { run: number; output: string; failure: string | null }[] = [];
    for (let run = 1; run <= RUNS; run += 1) {
      const baked = await bakePlayerAction({
        apiKey, model: "gemini-3.5-flash-lite",
        input: test.input, characterName: "Rook", sceneExcerpt: test.scene,
        onGenerationCost: (measurement) => costs.push({ ...measurement, caseLabel: test.label, run }),
      });
      const failure = test.check(baked, test.input);
      if (!failure) passes += 1;
      runs.push({ run, output: baked, failure });
      console.log(`\n[${test.label}] run ${run}: ${failure ? "FAIL — " + failure : "pass"}\nIN:  ${test.input}\nOUT: ${baked}`);
    }
    caseResults.push({ label: test.label, input: test.input, scene: test.scene, passes, runs });
    console.log(`${test.label}: ${passes}/${RUNS} passes`);
    if (passes < 2) failures.push(`${test.label}: only ${passes}/${RUNS} samples preserved the baking contract`);
  }
  const totalCostUsd = costs.reduce((sum, measurement) => sum + (measurement.costUsd ?? 0), 0);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "results.json"), JSON.stringify({ label, totalCostUsd, cases: caseResults, costs }, null, 2));
  console.log(`measured cost: $${totalCostUsd.toFixed(6)}`);
  console.log(JSON.stringify({ outDir, totalCostUsd }));
  if (failures.length) {
    console.error("PROBE FAIL:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log("PROBE PASS: baking contract held in at least 2/3 samples for every case");
}
void main().catch((error) => { console.error(error); process.exit(1); });
