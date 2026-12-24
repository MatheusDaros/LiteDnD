// Live battle-dynamics battery. Drives short combat scenarios through the real
// app using the growth-marathon CDP driver, preserves transcripts/state, then a
// judge model scores exercised battle properties against canonical evidence.
//
// usage:
//   node scripts/battle-eval/run.mjs --genre medieval-ambush --runs 1 --label smoke
//   node scripts/battle-eval/run.mjs --runs 3 --label full
// Requires the app at LITEDND_APP_URL (default http://localhost:3100/play) and
// Chrome CDP on localhost:29229. Results are intentionally ignored by git.

import { connect } from "../growth-marathon/driver.mjs";
import { adaptBattleAction, initPlayerAgent, playerAgentActive } from "./player-agent.mjs";
import { BATTLE_PROPERTIES, BATTLE_SCENARIOS } from "./scenarios.mjs";
import { aggregateVerdicts, canonicalEvidenceFromRun, judgeBattleRun } from "./judge.mjs";
import { appendFileSync, mkdirSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : fallback;
};
const hasFlag = (name) => args.includes(`--${name}`);
const label = argValue("label", "run").replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "") || "run";
const selected = new Set(String(argValue("genre", "all")).split(",").map((id) => id.trim()).filter(Boolean));
const runCount = Math.max(1, Number(argValue("runs", "1")) || 1);
const maxTurns = Number(argValue("max-turns", "0")) || 0;
const judgeEnabled = !hasFlag("skip-judge");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outDir = join(here, "results", `${stamp}-${label}`);
mkdirSync(outDir, { recursive: true });
const eventsPath = join(outDir, "events.jsonl");
const log = (...parts) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...parts);
const recordEvent = (entry) => appendFileSync(eventsPath, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

function parseArgsScenario() {
  const scenarios = BATTLE_SCENARIOS.filter((scenario) => selected.has("all") || selected.has(scenario.id));
  if (!scenarios.length) {
    console.error(`No scenarios selected. Valid ids: ${BATTLE_SCENARIOS.map((scenario) => scenario.id).join(", ")}`);
    process.exit(1);
  }
  return scenarios;
}

function normalizeMessages(messages) {
  return (messages ?? []).map((message) => ({
    id: message.id,
    role: message.role,
    turnNumber: message.turnNumber,
    rawText: message.rawText,
    prose: message.prose,
    typedInput: message.typedInput,
    vectors: message.vectors,
    diceCheck: message.diceCheck,
    memoryRejections: message.memoryRejections,
    inventoryDelta: message.inventoryDelta,
    createdAt: message.createdAt,
  }));
}

function mergeTranscript(target, state) {
  for (const message of normalizeMessages(state?.activeMessages)) {
    const existing = target.get(message.id);
    if (existing) existing.message = message;
    else target.set(message.id, { order: target.size, message });
  }
  // Message ids are random and player/GM messages share a turn number. Preserve
  // the first-seen transcript order; lexical id ordering can reverse action and outcome.
  return [...target.values()].sort((a, b) => a.order - b.order).map((entry) => entry.message);
}

async function fullSnapshot(api) {
  const raw = await api.evaluate("JSON.stringify(window.litednd?.readState?.() ?? null)");
  return raw ? JSON.parse(raw) : null;
}

function conditionMap(state) {
  return new Map((state?.characterFacts ?? []).map((character) => [character.id, {
    name: character.name,
    isPlayer: character.isPlayer === true,
    healthState: character.healthState,
    conditions: [...(character.conditions ?? [])].sort(),
  }]));
}

function diffConditions(beforeState, afterState, turnNumber) {
  const before = conditionMap(beforeState);
  const after = conditionMap(afterState);
  const events = [];
  for (const [id, now] of after.entries()) {
    const prior = before.get(id);
    const beforeConditions = new Set(prior?.conditions ?? []);
    const afterConditions = new Set(now.conditions);
    const added = [...afterConditions].filter((condition) => !beforeConditions.has(condition));
    const removed = [...beforeConditions].filter((condition) => !afterConditions.has(condition));
    const healthChanged = (prior?.healthState ?? null) !== (now.healthState ?? null);
    if (!added.length && !removed.length && !healthChanged) continue;
    events.push({
      turnNumber,
      characterId: id,
      characterName: now.name,
      isPlayer: now.isPlayer,
      healthBefore: prior?.healthState,
      healthAfter: now.healthState,
      addedConditions: added,
      removedConditions: removed,
    });
  }
  return events;
}

function growthDiff(before, after) {
  if (!before || !after) return null;
  const beforeLog = before.growthLog ?? [];
  const afterLog = after.growthLog ?? [];
  const abilities = {};
  for (const key of Object.keys(after.abilityScores ?? {})) {
    const delta = (after.abilityScores[key] ?? 0) - (before.abilityScores?.[key] ?? 0);
    if (delta) abilities[key] = { before: before.abilityScores?.[key], after: after.abilityScores[key] };
  }
  return {
    abilities,
    skillsBefore: before.skills?.length ?? 0,
    skillsAfter: after.skills?.length ?? 0,
    newSkills: (after.skills ?? []).filter((skill) => !(before.skills ?? []).some((prior) => prior.label === skill.label)).map((skill) => skill.label),
    featsBefore: before.feats?.length ?? 0,
    featsAfter: after.feats?.length ?? 0,
    newFeats: (after.feats ?? []).filter((feat) => !(before.feats ?? []).includes(feat)),
    growthLogNew: afterLog.slice(beforeLog.length),
    progressAfter: after.progress ?? [],
    rejectionsAfter: after.growthRejections ?? [],
  };
}

async function compressIfPossible(api, runLog, reason) {
  const liteBefore = await api.snapshot();
  const fullBefore = await fullSnapshot(api);
  const post = await api.compressChapter({ log: (message) => runLog(`compression:${reason}`, message) });
  const fullAfter = await fullSnapshot(api);
  return { liteBefore, fullBefore, post, fullAfter };
}

function withoutCanonicalEvidence(run) {
  const copy = { ...run };
  delete copy.canonicalEvidence;
  return copy;
}

function mean(values) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function ancillaryScore(value) {
  return typeof value !== "number" ? "—" : value < 0 ? "n/a" : String(value);
}

function formatScoreCell(entries) {
  const judged = entries.filter((entry) => entry.judged !== false);
  if (!judged.length) return "unjudged";
  const exercised = judged.filter((entry) => entry.exercised);
  if (!exercised.length) return `— (0/${judged.length})`;
  const avg = mean(exercised.map((entry) => entry.score));
  return `${avg.toFixed(2)} (${exercised.length}/${judged.length})`;
}

function writeMarkdownReport({ outDir, label, runs }) {
  const abbreviations = {
    positioning: "pos", range: "rng", areaOfEffect: "aoe", cover: "cov", itemUsage: "item", equipmentProperties: "equip",
    maneuvers: "manuv", tactics: "tact", flanking: "flank", sneakAttack: "sneak", initiativeOrder: "init", friendlyFire: "ff",
  };
  const lines = [];
  lines.push(`# Battle dynamics evaluation — ${label}`);
  lines.push("");
  lines.push(`Runs: ${runs.length}. Scores are judge means over runs where the property was exercised; parentheses show exercised/runs. em dash means the fiction never put that property in play.`);
  lines.push("");
  lines.push(`| genre | ${BATTLE_PROPERTIES.map((property) => abbreviations[property]).join(" | ")} | conditions | growth | classifications |`);
  lines.push(`| --- | ${BATTLE_PROPERTIES.map(() => "---").join(" | ")} | --- | --- | --- |`);
  for (const scenario of BATTLE_SCENARIOS) {
    const genreRuns = runs.filter((run) => run.scenarioId === scenario.id);
    if (!genreRuns.length) continue;
    const cells = BATTLE_PROPERTIES.map((property) => formatScoreCell(genreRuns.map((run) => {
      const verdict = run.judge?.verdict?.properties?.[property];
      return { judged: Boolean(run.judge?.verdict), exercised: verdict?.exercised === true, score: verdict?.score ?? 0 };
    })));
    const conditionMean = mean(genreRuns.map((run) => run.judge?.verdict?.conditions?.score).filter((value) => typeof value === "number" && value >= 0));
    const growthMean = mean(genreRuns.map((run) => run.judge?.verdict?.growth?.score).filter((value) => typeof value === "number" && value >= 0));
    const classifications = genreRuns.map((run) => run.judge?.verdict?.dominantClassification ?? (run.error ? "run-error" : "unjudged")).join(", ");
    lines.push(`| ${scenario.id} | ${cells.join(" | ")} | ${conditionMean == null ? "—" : conditionMean.toFixed(2)} | ${growthMean == null ? "—" : growthMean.toFixed(2)} | ${classifications} |`);
  }
  lines.push("");
  lines.push("## Property key");
  lines.push("");
  for (const property of BATTLE_PROPERTIES) lines.push(`- \`${abbreviations[property]}\`: ${property}`);
  lines.push("");
  lines.push("## Measurement boundary");
  lines.push("");
  lines.push("The app does not currently expose raw ledger-extraction patches through the automation API. The judge therefore receives the full preserved transcript plus stronger canonical evidence: before/after character conditions, per-turn condition diffs, memory rejections, inventory state, dice payloads, chapter summaries, and growth diffs. Missing raw-patch visibility is a harness limitation, not interpreted as an engine failure.");
  lines.push("");
  lines.push("## Run findings");
  for (const run of runs) {
    lines.push("");
    lines.push(`### ${run.scenarioId} run ${run.runNumber}`);
    if (run.error) {
      lines.push(`- ERROR: ${run.error}`);
      continue;
    }
    lines.push(`- transcript: \`${run.transcriptFile}\``);
    lines.push(`- classification: ${run.judge?.verdict?.dominantClassification ?? "unjudged"}`);
    lines.push(`- summary: ${run.judge?.verdict?.overallSummary ?? "no judge verdict"}`);
    lines.push(`- conditions: score ${ancillaryScore(run.judge?.verdict?.conditions?.score)} — ${run.judge?.verdict?.conditions?.assessment ?? "unjudged"}`);
    lines.push(`- growth: score ${ancillaryScore(run.judge?.verdict?.growth?.score)} — ${run.judge?.verdict?.growth?.assessment ?? "unjudged"}`);
    const gaps = [];
    for (const property of BATTLE_PROPERTIES) {
      const verdict = run.judge?.verdict?.properties?.[property];
      if (!verdict?.exercised) continue;
      if (verdict.score < 1) gaps.push(`${property} ${verdict.score}${verdict.harnessArtifact ? " (harness artifact)" : ""}: ${verdict.assessment}`);
    }
    if (gaps.length) {
      lines.push("- imperfect exercised properties:");
      for (const gap of gaps) lines.push(`  - ${gap}`);
    } else lines.push("- no exercised property scored below 1");
  }
  const reportPath = join(outDir, "report.md");
  writeFileSync(reportPath, lines.join("\n") + "\n");
  return reportPath;
}

async function runOne({ api, scenario, runNumber, runDir }) {
  const runLog = (...parts) => log(`[${scenario.id}#${runNumber}]`, ...parts);
  const transcriptIds = new Map();
  const turnRecords = [];
  mkdirSync(runDir, { recursive: true });
  const eventPath = join(runDir, "events.jsonl");
  const recordRun = (entry) => appendFileSync(eventPath, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");

  runLog("creating campaign");
  const openingLite = await api.createCampaign({ world: scenario.world, character: scenario.character, difficulty: scenario.difficulty, log: runLog });
  const openingFull = await fullSnapshot(api);
  let previousFull = openingFull;
  let midBattleCompressions = 0;
  mergeTranscript(transcriptIds, previousFull);
  writeFileSync(join(runDir, "state-opening.json"), JSON.stringify(previousFull, null, 2));
  recordRun({ type: "campaign-created", openingLite });

  const browserKey = await api.evaluate(`localStorage.getItem('litednd:apiKey') ?? ''`).catch(() => "");
  initPlayerAgent(typeof browserKey === "string" ? browserKey : "");
  if (!playerAgentActive()) runLog("WARNING: player agent has no Gemini key; using scripted intents verbatim");

  const intents = maxTurns ? scenario.intents.slice(0, maxTurns) : scenario.intents;
  for (const [index, intent] of intents.entries()) {
    let lite = await api.snapshot();
    if (lite?.compressionPending) {
      runLog("narrator proposed chapter compression mid-battle; compressing before continuing");
      mergeTranscript(transcriptIds, await fullSnapshot(api));
      const compressed = await compressIfPossible(api, runLog, "mid-battle");
      mergeTranscript(transcriptIds, compressed.fullBefore);
      previousFull = compressed.fullAfter;
      midBattleCompressions += 1;
      recordRun({ type: "chapter-compressed", when: "mid-battle", beforeIntent: index, mechanics: compressed.post.mechanics });
    }

    lite = await api.snapshot();
    const typed = await adaptBattleAction({ intent, sceneExcerpt: lite?.sceneExcerpt ?? "", characterName: lite?.playerName ?? "the player" });
    runLog(`turn ${index + 1}/${intents.length}:`, typed.slice(0, 110));
    const postLite = await api.playTurn(typed, { log: (message) => runLog(message) });
    const postFull = await fullSnapshot(api);
    const messages = mergeTranscript(transcriptIds, postFull);
    const conditionEvents = diffConditions(previousFull, postFull, postFull?.turnCount ?? postLite.turnCount);
    if (conditionEvents.length) runLog("condition events:", JSON.stringify(conditionEvents));
    const turnRecord = {
      index,
      intent,
      typed,
      postTurnCount: postFull?.turnCount ?? postLite.turnCount,
      conditionEvents,
      degradedMemory: postLite.degradedMemory === true,
    };
    turnRecords.push(turnRecord);
    recordRun({ type: "turn", ...turnRecord, messages: messages.length });
    writeFileSync(join(runDir, `state-turn-${String(index + 1).padStart(2, "0")}.json`), JSON.stringify(postFull, null, 2));
    previousFull = postFull;
  }

  mergeTranscript(transcriptIds, previousFull);
  runLog("compressing final battle chapter");
  let compressed = null;
  try {
    compressed = await compressIfPossible(api, runLog, "final");
    mergeTranscript(transcriptIds, compressed.fullBefore);
    recordRun({ type: "chapter-compressed", when: "final", mechanics: compressed.post.mechanics });
  } catch (error) {
    runLog("final compression failed:", String(error).slice(0, 160));
    recordRun({ type: "compression-error", error: String(error).slice(0, 500) });
  }

  const finalState = compressed?.fullAfter ?? await fullSnapshot(api);
  writeFileSync(join(runDir, "state-final.json"), JSON.stringify(finalState, null, 2));
  const transcriptMessages = mergeTranscript(transcriptIds, finalState);
  const transcriptPath = join(runDir, "transcript.json");
  writeFileSync(transcriptPath, JSON.stringify(transcriptMessages, null, 2));
  const transcriptMarkdown = transcriptMessages.map((message) => `## turn ${message.turnNumber} — ${message.role}${message.typedInput ? `\ntyped: ${message.typedInput}` : ""}\n\n${message.prose ?? message.rawText ?? ""}`).join("\n\n");
  writeFileSync(join(runDir, "transcript.md"), transcriptMarkdown + "\n");

  const finalMechanics = finalState?.playerMechanics ?? compressed?.post?.mechanics;
  const growth = growthDiff(openingFull?.playerMechanics ?? openingLite.mechanics, finalMechanics);
  const canonicalEvidence = canonicalEvidenceFromRun({ openingState: openingFull, finalState, transcriptMessages, turnRecords, growthDiff: growth });
  writeFileSync(join(runDir, "canonical-evidence.json"), JSON.stringify(canonicalEvidence, null, 2));

  let judge = null;
  if (judgeEnabled) {
    runLog("judging transcript");
    const apiKey = process.env.GEMINI_API_KEY || (typeof browserKey === "string" ? browserKey : "");
    if (!apiKey) throw new Error("GEMINI_API_KEY/browser key required for battle judge");
    judge = await judgeBattleRun({ apiKey, scenario, transcriptMessages, canonicalEvidence });
    writeFileSync(join(runDir, "judge.json"), JSON.stringify(judge, null, 2));
    runLog("judge classification:", judge.verdict?.dominantClassification, "cost", judge.judgeMeta?.costUsd?.toFixed(4));
    recordRun({ type: "judge-complete", classification: judge.verdict?.dominantClassification, costUsd: judge.judgeMeta?.costUsd });
  }

  return {
    scenarioId: scenario.id,
    runNumber,
    runDir,
    transcriptFile: join(runDir, "transcript.md"),
    turns: turnRecords.length,
    midBattleCompressions,
    growth,
    canonicalEvidence,
    judge,
  };
}

async function main() {
  const scenarios = parseArgsScenario();
  recordEvent({ type: "run-set-started", label, scenarios: scenarios.map((scenario) => scenario.id), runCount, maxTurns, judgeEnabled });
  log("results directory:", outDir);
  const api = await connect();
  const appUrl = process.env.LITEDND_APP_URL ?? "http://localhost:3100/play";
  // The attached target may initially be another localhost origin. Navigate it to
  // the game before writing media settings, or the localStorage write lands on the
  // wrong origin and paid image generation stays enabled in the real game tab.
  await api.navigate(appUrl);
  await api.sleep(5000);
  try {
    await api.waitApi(20000);
  } catch {
    console.error(`window.litednd never appeared at ${appUrl}`);
    console.error("start a production build first: npm run build && npx next start -p 3100");
    process.exit(1);
  }
  await api.disableMedia();
  await api.ensureApiKey();
  await api.navigate(appUrl);
  await api.sleep(5000);
  await api.waitApi();

  const runs = [];
  for (const scenario of scenarios) {
    for (let runNumber = 1; runNumber <= runCount; runNumber += 1) {
      const runDir = join(outDir, scenario.id, `run-${runNumber}`);
      try {
        const run = await runOne({ api, scenario, runNumber, runDir });
        runs.push(run);
        writeFileSync(join(outDir, "runs-partial.json"), JSON.stringify(runs.map(withoutCanonicalEvidence), null, 2));
      } catch (error) {
        const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
        log(`[${scenario.id}#${runNumber}] RUN ERROR:`, message.slice(0, 220));
        recordEvent({ type: "run-error", scenarioId: scenario.id, runNumber, error: message.slice(0, 800) });
        runs.push({ scenarioId: scenario.id, runNumber, runDir, error: message.slice(0, 800), turns: 0 });
        try {
          await api.navigate(appUrl);
          await api.sleep(5000);
          await api.waitApi();
        } catch { /* next run will surface the same infrastructure failure */ }
      }
    }
  }

  const matrix = aggregateVerdicts(runs);
  writeFileSync(join(outDir, "matrix.json"), JSON.stringify(matrix, null, 2));
  writeFileSync(join(outDir, "runs.json"), JSON.stringify(runs.map(withoutCanonicalEvidence), null, 2));
  const reportPath = writeMarkdownReport({ outDir, label, runs });
  recordEvent({ type: "run-set-complete", reportPath, runs: runs.length });
  log("=== BATTLE EVAL COMPLETE ===");
  log("report:", reportPath);
  log("results:", outDir);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  recordEvent({ type: "fatal", error: String(error?.stack ?? error).slice(0, 1200) });
  process.exit(1);
});
