// Combine judged run directories from multiple run sets into one matrix/report
// without replaying battles or copying transcripts.
//
// usage:
//   node scripts/battle-eval/combine.mjs --label pilot-combined <run-dir> [...]

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { basename, dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { aggregateVerdicts } from "./judge.mjs";
import { writeMarkdownReport } from "./reporting.mjs";
import { BATTLE_SCENARIOS } from "./scenarios.mjs";

const args = process.argv.slice(2);
const labelIndex = args.indexOf("--label");
const label = (labelIndex >= 0 ? args[labelIndex + 1] : "combined").replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "combined";
const runDirArgs = [];
for (let index = 0; index < args.length; index += 1) {
  if (args[index].startsWith("--")) {
    if (args[index] === "--label") index += 1;
    continue;
  }
  runDirArgs.push(args[index]);
}
if (!runDirArgs.length) {
  console.error("usage: node scripts/battle-eval/combine.mjs [--label combined] <run-dir> [...]");
  process.exit(1);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const here = dirname(fileURLToPath(import.meta.url));
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = join(here, "results", `${stamp}-${label}`);
mkdirSync(outDir, { recursive: true });

const scenarioCounts = new Map();
const runs = [];
const sources = [];
for (const arg of runDirArgs) {
  const runDir = resolve(arg);
  const scenarioId = basename(dirname(runDir));
  if (!BATTLE_SCENARIOS.some((scenario) => scenario.id === scenarioId)) throw new Error(`unknown scenario directory for ${runDir}`);
  const judgePath = join(runDir, "judge.json");
  if (!existsSync(judgePath)) throw new Error(`${runDir} has no judge.json; re-judge it before combining`);
  const canonicalPath = join(runDir, "canonical-evidence.json");
  const canonical = existsSync(canonicalPath) ? readJson(canonicalPath) : null;
  const nextNumber = (scenarioCounts.get(scenarioId) ?? 0) + 1;
  scenarioCounts.set(scenarioId, nextNumber);
  const turnCount = readdirSync(runDir).filter((name) => /^state-turn-\d+\.json$/.test(name)).length;
  runs.push({
    scenarioId,
    runNumber: nextNumber,
    runDir,
    transcriptFile: join(runDir, "transcript.md"),
    turns: turnCount,
    midBattleCompressions: 0,
    growth: canonical?.growthDiff ?? null,
    judge: readJson(judgePath),
  });
  sources.push({ scenarioId, combinedRunNumber: nextNumber, sourceRunDir: runDir });
}

writeFileSync(join(outDir, "sources.json"), JSON.stringify(sources, null, 2));
writeFileSync(join(outDir, "runs.json"), JSON.stringify(runs, null, 2));
writeFileSync(join(outDir, "matrix.json"), JSON.stringify(aggregateVerdicts(runs), null, 2));
const reportPath = writeMarkdownReport({ outDir, label, runs });
console.log("combined report:", reportPath);
console.log("runs:", runs.length, "scenarios:", scenarioCounts.size);
