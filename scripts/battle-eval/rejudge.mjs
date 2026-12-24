// Rebuild preserved battle transcripts from per-turn state snapshots and rerun
// the judge offline. This lets judge/evidence fixes reuse expensive live runs.
//
// usage:
//   node scripts/battle-eval/rejudge.mjs path/to/results/<set>/<genre>/run-1 [...]
//   node scripts/battle-eval/rejudge.mjs --prepare-only <run-dir>   # no paid judge call

import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { basename, dirname, join, resolve } from "path";
import { mergeTranscript, readTurnRecords, writeTranscriptFiles } from "./artifacts.mjs";
import { canonicalEvidenceFromRun, judgeBattleRun } from "./judge.mjs";
import { BATTLE_SCENARIOS } from "./scenarios.mjs";

const args = process.argv.slice(2);
const prepareOnly = args.includes("--prepare-only");
const runDirs = args.filter((arg) => !arg.startsWith("--"));
if (!runDirs.length) {
  console.error("usage: node scripts/battle-eval/rejudge.mjs [--prepare-only] <run-dir> [...]");
  process.exit(1);
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function preserveOriginal(runDir, name) {
  const path = join(runDir, name);
  const original = join(runDir, name.replace(/\.json$/, ".original.json"));
  if (existsSync(path) && !existsSync(original)) copyFileSync(path, original);
}

function stateSnapshotPaths(runDir) {
  const names = new Set(readdirSync(runDir));
  const paths = [];
  if (names.has("state-opening.json")) paths.push(join(runDir, "state-opening.json"));
  const turnNames = [...names]
    .filter((name) => /^state-turn-\d+\.json$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]));
  for (const name of turnNames) paths.push(join(runDir, name));
  if (names.has("state-final.json")) paths.push(join(runDir, "state-final.json"));
  return paths;
}

function rebuildTranscript(runDir) {
  const merged = new Map();
  let messages = [];
  for (const path of stateSnapshotPaths(runDir)) messages = mergeTranscript(merged, readJson(path));
  return messages;
}

async function rejudgeOne(runDirArg) {
  const runDir = resolve(runDirArg);
  const scenarioId = basename(dirname(runDir));
  const scenario = BATTLE_SCENARIOS.find((candidate) => candidate.id === scenarioId);
  if (!scenario) throw new Error(`unknown scenario directory for ${runDir}`);
  for (const required of ["state-opening.json", "state-final.json", "canonical-evidence.json"]) {
    if (!existsSync(join(runDir, required))) throw new Error(`${runDir} missing ${required}`);
  }

  const transcriptMessages = rebuildTranscript(runDir);
  if (!transcriptMessages.length) throw new Error(`${runDir} transcript reconstruction produced no messages`);
  preserveOriginal(runDir, "transcript.json");
  writeTranscriptFiles(runDir, transcriptMessages);

  const priorCanonical = readJson(join(runDir, "canonical-evidence.json"));
  const canonicalEvidence = canonicalEvidenceFromRun({
    openingState: readJson(join(runDir, "state-opening.json")),
    finalState: readJson(join(runDir, "state-final.json")),
    transcriptMessages,
    turnRecords: readTurnRecords(runDir),
    growthDiff: priorCanonical.growthDiff,
  });
  preserveOriginal(runDir, "canonical-evidence.json");
  writeFileSync(join(runDir, "canonical-evidence.json"), JSON.stringify(canonicalEvidence, null, 2));
  console.log(`${scenarioId}: rebuilt transcript=${transcriptMessages.length} dice=${canonicalEvidence.diceChecks.length} rejections=${canonicalEvidence.memoryRejections.length}`);
  if (prepareOnly) return;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY required unless --prepare-only is used");
  const judge = await judgeBattleRun({ apiKey, scenario, transcriptMessages, canonicalEvidence });
  preserveOriginal(runDir, "judge.json");
  writeFileSync(join(runDir, "judge.json"), JSON.stringify(judge, null, 2));
  console.log(`${scenarioId}: rejudged classification=${judge.verdict?.dominantClassification} cost=$${judge.judgeMeta?.costUsd?.toFixed(4)}`);
}

for (const runDir of runDirs) await rejudgeOne(runDir);
