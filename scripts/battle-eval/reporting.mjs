// Shared Markdown report generation for live and rejudged battle run sets.

import { writeFileSync } from "fs";
import { join } from "path";
import { BATTLE_PROPERTIES, BATTLE_SCENARIOS } from "./scenarios.mjs";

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

export function writeMarkdownReport({ outDir, label, runs }) {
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

