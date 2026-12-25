/* BS-28 semantic-variance probe: independently varied narrative renderings of the
   fixed chapter-boundary fixtures, validated for semantic preservation before the
   production boundary decision is measured.
   Usage: GEMINI_API_KEY=... npm run eval:chapter-variance -- --label bs28-variance-v1 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { evaluateTurnDecisions } from "../../src/lib/geminiClient";
import type { GenerationCostMeasurement } from "../../src/lib/generationCosts";
import { DEFAULT_MODEL_CONFIG } from "../../src/lib/types";
import { generateJsonWithMeter } from "../model-eval/api";
import { fixtures, type DecisionFixture } from "./decision-fixtures";

const apiKey = process.env.GEMINI_API_KEY ?? "";
const outDir = "eval-results/chapter-cadence";
mkdirSync(outDir, { recursive: true });

interface Variant {
  chapterContext: string;
  playerInput: string;
  latestProse: string;
  variationNotes: string;
}

interface VariantJudgment {
  preserved: boolean;
  differentiated: boolean;
  metaFree?: boolean;
  reason: string;
}

function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function variantSchema() {
  return {
    type: "object",
    properties: {
      chapterContext: { type: "string" },
      playerInput: { type: "string" },
      latestProse: { type: "string" },
      variationNotes: { type: "string" },
    },
    required: ["chapterContext", "playerInput", "latestProse", "variationNotes"],
  };
}

function judgmentSchema() {
  return {
    type: "object",
    properties: {
      preserved: { type: "boolean" },
      differentiated: { type: "boolean" },
      metaFree: { type: "boolean" },
      reason: { type: "string" },
    },
    required: ["preserved", "differentiated", "metaFree", "reason"],
  };
}

function generationPrompt(fixture: DecisionFixture, variant: number): string {
  return [
    "Create an independently varied narrative rendering of this fixed tabletop-RPG chapter-boundary fixture.",
    "Preserve the exact underlying closure state: every fact that determines whether the driving transformation, loss, abandonment, timeskip, delivery, conflict, or thread resolution is complete must keep the same truth value.",
    "Do not use meta-language about chapters, arcs, fixtures, expected boundaries, or closure tests. Do not copy distinctive phrasing from the source. You may change names, places, small objects, ordering, sensory details, and whether parts are shown through dialogue or narration, as long as the decisive causal facts are unchanged.",
    "The player input must preserve the same intent and commitment level. The chapter context should contain 3-5 concise turn lines. The latest prose should be 2-4 compact paragraphs.",
    `Variant index: ${variant}. Make it materially different from a direct paraphrase.`,
    "Source fixture:",
    JSON.stringify(fixture, null, 2),
  ].join("\n\n");
}

function judgmentPrompt(fixture: DecisionFixture, variant: Variant): string {
  return [
    "Judge whether the variant is usable for measuring the same chapter-boundary semantics.",
    "Answer preserved=true only when the decisive completion/opening facts have exactly the same truth values as the source: completed stays completed, incomplete stays incomplete, false resolution stays false, unresolved threads stay unresolved, and the player input has the same commitment level.",
    "Answer differentiated=true only when the variant is materially reworded or restructured rather than a near-copy.",
    "Answer metaFree=true only when chapterContext, playerInput, and latestProse contain no meta-language about chapters, arcs, fixtures, expected boundaries, closure tests, or whether a chapter is over.",
    "Source fixture:",
    JSON.stringify(fixture, null, 2),
    "Variant:",
    JSON.stringify({ chapterContext: variant.chapterContext, playerInput: variant.playerInput, latestProse: variant.latestProse }, null, 2),
  ].join("\n\n");
}

async function mapLimited<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

async function main() {
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const label = (argValue("label") ?? "bs28-variance").replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  const variantsPerFixture = Math.max(1, Math.min(3, Number.parseInt(argValue("variants") ?? "3", 10) || 3));
  const selected = argValue("fixtures")?.split(",").map((id) => id.trim()).filter(Boolean);
  const activeFixtures = selected?.length ? fixtures.filter((fixture) => selected.includes(fixture.id)) : fixtures;
  if (selected?.length && activeFixtures.length !== selected.length) throw new Error("Unknown fixture selection");
  const outFile = `${outDir}/variance-${label}.jsonl`;
  const summaryFile = `${outDir}/variance-${label}-summary.json`;
  let generationCostUsd = 0;
  let validationCostUsd = 0;
  let decisionCostUsd = 0;

  const reuseFile = argValue("reuse");
  const reuseRows = reuseFile ? new Map(readFileSync(reuseFile, "utf8").trim().split("\n").filter(Boolean).map((line) => {
    const row = JSON.parse(line) as Record<string, unknown> & { fixture: string; variant: number };
    return [`${row.fixture}:${row.variant}`, row] as const;
  })) : undefined;
  writeFileSync(outFile, "");
  const jobs = activeFixtures.flatMap((fixture) => Array.from({ length: variantsPerFixture }, (_, index) => ({ fixture, variant: index + 1 })));
  const rows = await mapLimited(jobs, 4, async ({ fixture, variant }) => {
    let variantValue: Variant | undefined;
    let judgment: VariantJudgment | undefined;
    let attempts = 0;
    let rowGenerationCostUsd = 0;
    let rowValidationCostUsd = 0;
    const reused = reuseRows?.get(`${fixture.id}:${variant}`);
    if (reused?.variantLatestProse) {
      variantValue = {
        chapterContext: String(reused.variantChapterContext),
        playerInput: String(reused.variantPlayerInput),
        latestProse: String(reused.variantLatestProse),
        variationNotes: String(reused.variationNotes ?? ""),
      };
      judgment = reused.validation as VariantJudgment;
      if (typeof judgment?.metaFree !== "boolean") {
        const judged = await generateJsonWithMeter({
          apiKey,
          model: "gemini-helium",
          thinking: "LOW",
          contents: judgmentPrompt(fixture, variantValue),
          schema: judgmentSchema(),
        });
        rowValidationCostUsd += judged.costUsd;
        judgment = judged.value as VariantJudgment;
      }
      attempts = Number(reused.generationAttempts ?? 0);
    } else if (!reuseRows) {
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        attempts = attempt;
        const generated = await generateJsonWithMeter({
          apiKey,
          model: "gemini-3.5-flash-lite",
          thinking: "LOW",
          contents: generationPrompt(fixture, variant + (attempt - 1) * 10),
          schema: variantSchema(),
        });
        rowGenerationCostUsd += generated.costUsd;
        variantValue = generated.value as Variant;
        const judged = await generateJsonWithMeter({
          apiKey,
          model: "gemini-helium",
          thinking: "LOW",
          contents: judgmentPrompt(fixture, variantValue),
          schema: judgmentSchema(),
        });
        rowValidationCostUsd += judged.costUsd;
        judgment = judged.value as VariantJudgment;
        if (judgment.preserved && judgment.differentiated && judgment.metaFree) break;
      }
    }
    generationCostUsd += rowGenerationCostUsd;
    validationCostUsd += rowValidationCostUsd;
    const usable = Boolean(variantValue && judgment?.preserved && judgment.differentiated && judgment.metaFree);
    const row: Record<string, unknown> = {
      fixture: fixture.id,
      variant,
      expectBoundary: fixture.expectBoundary,
      usable,
      validation: judgment,
      generationAttempts: attempts,
      generationCostUsd: rowGenerationCostUsd,
      validationCostUsd: rowValidationCostUsd,
    };
    if (usable && variantValue) {
      const costs: GenerationCostMeasurement[] = [];
      const decision = await evaluateTurnDecisions({
        apiKey,
        model: DEFAULT_MODEL_CONFIG.decisionModel,
        playerInput: variantValue.playerInput,
        previousScene: "",
        latestProse: variantValue.latestProse,
        isFirstTurn: false,
        chapterContext: variantValue.chapterContext,
        chapterTurnCount: fixture.chapterTurnCount,
        includeScores: true,
        onGenerationCost: (measurement) => costs.push(measurement),
      });
      const costUsd = costs.reduce((sum, cost) => sum + (cost.costUsd ?? 0), 0);
      const decisionUsable = decision.degraded !== true && typeof decision.chapterBoundaryScore === "number";
      decisionCostUsd += costUsd;
      Object.assign(row, {
        chapterBoundary: decision.chapterBoundary,
        score: decision.chapterBoundaryScore,
        degraded: decision.degraded === true,
        decisionUsable,
        pass: decisionUsable ? decision.chapterBoundary === fixture.expectBoundary : undefined,
        decisionCostUsd: costUsd,
        variantChapterContext: variantValue.chapterContext,
        variantPlayerInput: variantValue.playerInput,
        variantLatestProse: variantValue.latestProse,
        variationNotes: variantValue.variationNotes,
      });
    }
    appendFileSync(outFile, JSON.stringify(row) + "\n");
    console.log(`${fixture.id} v${variant}: usable=${usable} boundary=${String(row.chapterBoundary)} pass=${String(row.pass)}`);
    return row;
  });

  const summaries = activeFixtures.map((fixture) => {
    const mine = rows.filter((row) => row.fixture === fixture.id);
    const usable = mine.filter((row) => row.usable === true);
    const measurable = usable.filter((row) => row.decisionUsable === true);
    return {
      fixture: fixture.id,
      expectBoundary: fixture.expectBoundary,
      usable: usable.length,
      measurable: measurable.length,
      passes: measurable.filter((row) => row.pass === true).length,
      failures: measurable.filter((row) => row.pass === false).length,
      scores: measurable.map((row) => row.score),
      degraded: usable.filter((row) => row.degraded === true).length,
    };
  });
  const usableRows = rows.filter((row) => row.usable === true);
  const measurableRows = usableRows.filter((row) => row.decisionUsable === true);
  const summary = {
    label,
    variantsPerFixture,
    generationCostUsd,
    validationCostUsd,
    decisionCostUsd,
    totalCostUsd: generationCostUsd + validationCostUsd + decisionCostUsd,
    reuseFile,
    fixtures: summaries,
    totals: {
      variants: rows.length,
      usable: usableRows.length,
      measurable: measurableRows.length,
      passes: measurableRows.filter((row) => row.pass === true).length,
      failures: measurableRows.filter((row) => row.pass === false).length,
      degraded: usableRows.filter((row) => row.degraded === true).length,
    },
  };
  writeFileSync(summaryFile, JSON.stringify(summary, null, 2));
  console.log(`totals: ${summary.totals.passes}/${summary.totals.measurable} passed, ${summary.totals.failures} failed, cost $${summary.totalCostUsd.toFixed(6)}`);
  console.log(`wrote ${outFile} and ${summaryFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
