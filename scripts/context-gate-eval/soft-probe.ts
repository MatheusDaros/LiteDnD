// Soft context-gating measurement: digest substitution savings/adequacy and
// cache-stability ordering on the preserved context-turn fixture.
//
// usage: GEMINI_API_KEY=... npx tsx scripts/context-gate-eval/soft-probe.ts [--label soft-v1] [--skip-judge]

import { existsSync, rmSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { generateJsonWithMeter } from "../model-eval/api";
import { buildNarrationContext, diceBindingBlock } from "../../src/lib/prompts";
import { retrievePreciseJournal } from "../../src/lib/ledgerRetrieval";
import type { GameSession, JournalEntry } from "../../src/lib/types";
import type { ContextFixtureTurn } from "./fixture";

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
const label = process.argv.includes("--label") ? process.argv[process.argv.indexOf("--label") + 1] : "soft-v1";
const skipJudge = process.argv.includes("--skip-judge");
const fixturePath = "evidence/context-gate-eval/context-turns-v1.json";
const priorResultsPath = "evidence/context-gate-eval/context-gate-v1/results.json";
const outDir = `evidence/context-gate-eval/${label}`;
const lockPath = `evidence/context-gate-eval/${label}.lock`;

const blockTypes = [
  "worldBrief",
  "characterSetup",
  "compressedChapters",
  "inventoryStates",
  "locationsPresence",
  "characterKnowledge",
  "playerCapabilities",
  "retrievedJournal",
  "activeTranscript",
] as const;
type BlockType = typeof blockTypes[number];

interface ContextBlock {
  type: BlockType;
  content: string;
  estimatedTokens: number;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function sectionMap(context: string): Map<string, string> {
  const matches = [...context.matchAll(/^## (.+)$/gm)];
  const sections = new Map<string, string>();
  matches.forEach((match, index) => {
    const start = (match.index ?? 0) + match[0].length;
    const end = index + 1 < matches.length ? matches[index + 1].index ?? context.length : context.length;
    sections.set(match[1].trim(), context.slice(start, end).trim());
  });
  return sections;
}

function parseCanonicalLedger(section: string): Record<string, unknown> {
  const firstJsonLine = section.split(/\r?\n/).find((line) => line.trim().startsWith("{"));
  if (!firstJsonLine) return {};
  try {
    return JSON.parse(firstJsonLine) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function journalPayload(section: string): string {
  return section.split(/\r?\n/).map((line) => line.trim()).find((line) => line.startsWith("{") || line.startsWith("[") || line.startsWith("(")) ?? "";
}

function lastJsonPayload(section: string): string {
  return [...section.split(/\r?\n/)].reverse().map((line) => line.trim()).find((line) => line.startsWith("{")) ?? "";
}

function extractBlocks(session: GameSession, input: string, turn: ContextFixtureTurn): { blocks: ContextBlock[]; journalMemories: JournalEntry[]; fullContext: string } {
  const journalMemories = retrievePreciseJournal(session, input, 12);
  const fullContext = buildNarrationContext(session, input, false, {
    journalMemories,
    ...(turn.diceCheck?.plan && turn.diceCheck.roll ? { diceBinding: diceBindingBlock(turn.diceCheck.plan, turn.diceCheck.roll) } : {}),
  });
  const sections = sectionMap(fullContext);
  const canonicalSection = [...sections.entries()].find(([title]) => title.startsWith("Canonical Ledger Hard State"))?.[1] ?? "";
  const canonical = parseCanonicalLedger(canonicalSection);
  const contents: Record<BlockType, string> = {
    worldBrief: sections.get("World Settings") ?? "",
    characterSetup: sections.get("Character Setup") ?? "",
    compressedChapters: sections.get("Permanent Compressed Chapters") ?? "",
    inventoryStates: JSON.stringify({ inventory: canonical.inventory ?? [] }),
    locationsPresence: JSON.stringify({
      playerLocationId: canonical.playerLocationId,
      playerLocation: canonical.playerLocation,
      scenePresence: canonical.scenePresence ?? [],
    }),
    characterKnowledge: [...sections.entries()].find(([title]) => title.startsWith("Character Knowledge and Accessible Memories"))?.[1] ?? "",
    playerCapabilities: lastJsonPayload([...sections.entries()].find(([title]) => title.startsWith("Player Character Capabilities"))?.[1] ?? ""),
    retrievedJournal: journalPayload([...sections.entries()].find(([title]) => title.startsWith("Retrieved Journal Memories"))?.[1] ?? ""),
    activeTranscript: sections.get("Active Chapter Transcript") ?? "",
  };
  return {
    journalMemories,
    fullContext,
    blocks: blockTypes.map((type) => ({ type, content: contents[type], estimatedTokens: estimateTokens(contents[type]) })),
  };
}

function jsonArrayLength(text: string): number {
  try {
    const parsed = JSON.parse(text) as unknown;
    return Array.isArray(parsed) ? parsed.length : parsed && typeof parsed === "object" ? Object.keys(parsed).length : 0;
  } catch {
    return 0;
  }
}

function digestFor(block: ContextBlock, session: GameSession): string {
  switch (block.type) {
    case "worldBrief": return "world brief present; details elided";
    case "characterSetup": return "player character setup present; details elided";
    case "compressedChapters": return `${session.chapters.length} past chapters compressed`;
    case "inventoryStates": {
      const playerStacks = session.ledger.inventory.filter((item) => item.holder.type === "player");
      const playerItems = playerStacks.reduce((sum, item) => sum + item.quantity, 0);
      const otherStacks = session.ledger.inventory.length - playerStacks.length;
      return `carrying ${playerItems} items in ${playerStacks.length} stacks; ${otherStacks} other inventory stacks present`;
    }
    case "locationsPresence": {
      const presenceCount = session.characterFacts.filter((character) => character.presentInScene !== undefined).length;
      return `${session.ledger.locations.length} locations and ${presenceCount} presence records present`;
    }
    case "characterKnowledge": return `${session.characterFacts.length} character knowledge records present`;
    case "playerCapabilities": {
      const feats = session.playerMechanics?.feats.length ?? 0;
      const skills = session.playerMechanics?.skills.length ?? 0;
      return `${feats} feats and ${skills} skills recorded`;
    }
    case "retrievedJournal": return `${jsonArrayLength(block.content)} retrieved journal memories present`;
    case "activeTranscript": return `${session.activeMessages.length} active transcript messages present`;
  }
}

function digestSchema() {
  return {
    type: "object",
    required: ["sufficiency", "losesLoadBearingFact", "digestExistenceHelps", "assessment", "missingFacts", "evidenceQuotes"],
    properties: {
      sufficiency: { type: "string", enum: ["digest-sufficient", "existence-helpful-but-detail-loss", "critical-detail-loss"] },
      losesLoadBearingFact: { type: "boolean" },
      digestExistenceHelps: { type: "boolean" },
      assessment: { type: "string" },
      missingFacts: {
        type: "array",
        items: {
          type: "object",
          required: ["fact", "impact", "evidenceQuote"],
          properties: {
            fact: { type: "string" },
            impact: { type: "string", enum: ["minor", "material", "critical"] },
            evidenceQuote: { type: "string", maxLength: 240 },
          },
        },
      },
      evidenceQuotes: { type: "array", items: { type: "string", maxLength: 240 }, minItems: 2, maxItems: 6 },
    },
  };
}

type DigestVerdict = {
  sufficiency: "digest-sufficient" | "existence-helpful-but-detail-loss" | "critical-detail-loss";
  losesLoadBearingFact: boolean;
  digestExistenceHelps: boolean;
  assessment: string;
  missingFacts: { fact: string; impact: "minor" | "material" | "critical"; evidenceQuote: string }[];
  evidenceQuotes: string[];
};

function normalized(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function quoteAppearsIn(quote: string, source: string): boolean {
  const q = normalized(quote);
  const s = normalized(source);
  return s.includes(q) || s.replace(/\s+/g, "").includes(q.replace(/\s+/g, ""));
}

async function judgeDigest(turn: ContextFixtureTurn, block: ContextBlock, digest: string, availableSoftContext: string): Promise<{ verdict: DigestVerdict; costUsd: number; attempts: number; discardedQuotes: string[] }> {
  const source = [
    `PLAYER INPUT\n${turn.input}`,
    `FULL BLOCK\n${block.content}`,
    `DIGEST\n${digest}`,
    `AVAILABLE SOFT-GATED CONTEXT\n${availableSoftContext}`,
    `ACTUAL NARRATION\n${turn.narrationOutput}`,
  ].join("\n\n");
  const base = [
    "You are judging whether a one-line digest is a safe soft substitute for a low-scored context block.",
    "This case is deliberately adversarial: the cheap gate scored the block 0-1, but the prior ground-truth judge found unique load-bearing use in the actual narration. Compare the full block, the digest, the complete soft-gated context the GM would still see, the player input, and the actual narration. A fact counts as lost only when it is absent from the available soft-gated context as a whole; detail surviving in another retained block is not lost.",
    "The digest preserves existence/counts, not detail. Decide whether existence plus the other retained context is enough for coherent GM narration here, or whether specific detail loss would materially/critically damage continuity. digest-sufficient means no important detail is lost; existence-helpful-but-detail-loss means the digest prevents false absence but important specifics are still gone; critical-detail-loss means an essential continuity fact is gone.",
    "Use exact contiguous evidence quotes from the supplied source. Do not paraphrase inside evidenceQuote or evidenceQuotes.",
    JSON.stringify({ playerInput: turn.input, blockType: block.type, fullBlock: block.content, digest, availableSoftContext, actualNarration: turn.narrationOutput }),
  ].join("\n\n");
  let correction = "";
  let costUsd = 0;
  let verdict: DigestVerdict | null = null;
  let discardedQuotes: string[] = [];
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await generateJsonWithMeter({ apiKey: apiKey!, model: "gemini-helium", thinking: "LOW", contents: base + correction, schema: digestSchema() });
    costUsd += response.costUsd;
    verdict = response.value as DigestVerdict;
    const quotes = [...verdict.evidenceQuotes, ...verdict.missingFacts.map((fact) => fact.evidenceQuote)];
    discardedQuotes = quotes.filter((quote) => !quoteAppearsIn(quote, source));
    if (!discardedQuotes.length) return { verdict, costUsd, attempts: attempt, discardedQuotes };
    correction = `\n\nEXACT-QUOTE VALIDATION FAILURE: these strings were not exact contiguous quotes from the supplied source: ${JSON.stringify(discardedQuotes)}. Return the complete corrected verdict.`;
  }
  if (!verdict) throw new Error("digest judge returned no verdict");
  return { verdict, costUsd, attempts: 3, discardedQuotes };
}

function lcpBytes(left: string, right: string): number {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  const length = Math.min(a.length, b.length);
  let index = 0;
  while (index < length && a[index] === b[index]) index += 1;
  return index;
}

function sliceSection(prompt: string, start: number, end: number): string {
  return prompt.slice(start, end).trim();
}

function volatilityReordered(prompt: string): string {
  const canonicalAt = prompt.indexOf("## Canonical Ledger Hard State");
  const retrievedAt = prompt.indexOf("## Retrieved Journal Memories");
  const fixedAt = prompt.indexOf("When a character carries a voiceCard");
  const knowledgeAt = prompt.indexOf("## Character Knowledge and Accessible Memories");
  const capabilitiesAt = prompt.indexOf("## Player Character Capabilities");
  const transcriptAt = prompt.indexOf("## Active Chapter Transcript");
  const difficultyAt = prompt.indexOf("## Difficulty Contract");
  const diceAt = prompt.indexOf("## Committed Dice Result");
  const inputAt = prompt.indexOf("## Player Input");
  const tailAt = diceAt >= 0 ? diceAt : inputAt;
  const positions = [canonicalAt, retrievedAt, fixedAt, knowledgeAt, capabilitiesAt, transcriptAt, difficultyAt, tailAt];
  if (positions.some((position) => position < 0)) throw new Error(`prompt section boundary missing: ${JSON.stringify({ canonicalAt, retrievedAt, fixedAt, knowledgeAt, capabilitiesAt, transcriptAt, difficultyAt, tailAt })}`);
  const characterAt = prompt.indexOf("## Character Setup");
  const chaptersAt = prompt.indexOf("## Permanent Compressed Chapters");
  if (characterAt < 0 || chaptersAt < 0) throw new Error(`stable prompt section boundary missing: ${JSON.stringify({ characterAt, chaptersAt })}`);
  const world = prompt.slice(0, characterAt).trim();
  const character = prompt.slice(characterAt, chaptersAt).trim();
  const chapters = prompt.slice(chaptersAt, canonicalAt).trim();
  const canonical = sliceSection(prompt, canonicalAt, retrievedAt);
  const retrieved = sliceSection(prompt, retrievedAt, fixedAt);
  const fixedGuidance = sliceSection(prompt, fixedAt, knowledgeAt);
  const knowledge = sliceSection(prompt, knowledgeAt, capabilitiesAt);
  const capabilities = sliceSection(prompt, capabilitiesAt, transcriptAt);
  const transcript = sliceSection(prompt, transcriptAt, difficultyAt);
  const difficulty = sliceSection(prompt, difficultyAt, tailAt);
  const tail = prompt.slice(tailAt).trim();
  return [world, character, fixedGuidance, difficulty, chapters, capabilities, canonical, knowledge, retrieved, transcript, tail].filter(Boolean).join("\n\n");
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

async function main() {
  const resultsPath = join(outDir, "results.json");
  if (existsSync(resultsPath) && !process.argv.includes("--overwrite")) throw new Error(`${resultsPath} already exists; choose a new --label or pass --overwrite to replace it explicitly.`);
  let lockAcquired = false;
  const cleanupLock = () => {
    if (lockAcquired) rmSync(lockPath, { force: true });
  };
  process.on("exit", cleanupLock);
  process.once("SIGINT", () => {
    cleanupLock();
    process.exit(130);
  });
  process.once("SIGTERM", () => {
    cleanupLock();
    process.exit(143);
  });
  await mkdir(outDir, { recursive: true });
  try {
    await writeFile(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), { flag: "wx" });
    lockAcquired = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`${lockPath} already exists; another ${label} evaluation may be running. If no run is active, remove the stale lock file.`);
  }
  const fixture = JSON.parse(await readFile(fixturePath, "utf8")) as { turns: ContextFixtureTurn[] };
  const prior = JSON.parse(await readFile(priorResultsPath, "utf8")) as { rows: { id: string; blocks: { type: BlockType; decisionScore: number; judgeScore: number; estimatedTokens: number }[] }[] };
  const priorById = new Map(prior.rows.map((row) => [row.id, row]));

  const digestRows: unknown[] = [];
  const unsafeTargets: { turn: ContextFixtureTurn; block: ContextBlock; digest: string; availableSoftContext: string; priorBlock: { type: BlockType; decisionScore: number; judgeScore: number; estimatedTokens: number } }[] = [];
  let totalOriginalTokens = 0;
  let totalDigestTokens = 0;
  let substitutedBlocks = 0;

  for (const turn of fixture.turns) {
    const priorRow = priorById.get(turn.id);
    if (!priorRow) continue;
    const extracted = extractBlocks(turn.preState, turn.input, turn);
    let originalTokens = 0;
    let digestTokens = 0;
    const substituted: unknown[] = [];
    const softContextParts: string[] = [];
    const turnUnsafe: { block: ContextBlock; digest: string; priorBlock: { type: BlockType; decisionScore: number; judgeScore: number; estimatedTokens: number } }[] = [];
    for (const block of extracted.blocks) {
      const priorBlock = priorRow.blocks.find((entry) => entry.type === block.type);
      if (!priorBlock) continue;
      originalTokens += priorBlock.estimatedTokens;
      if (priorBlock.decisionScore <= 1) {
        const digest = digestFor(block, turn.preState);
        const tokens = estimateTokens(digest);
        digestTokens += tokens;
        substitutedBlocks += 1;
        substituted.push({ type: block.type, originalEstimatedTokens: priorBlock.estimatedTokens, digest, digestEstimatedTokens: tokens, decisionScore: priorBlock.decisionScore, judgeScore: priorBlock.judgeScore });
        softContextParts.push(`## ${block.type}\n${digest}`);
        if (priorBlock.judgeScore >= 2) turnUnsafe.push({ block, digest, priorBlock });
      } else {
        digestTokens += priorBlock.estimatedTokens;
        softContextParts.push(`## ${block.type}\n${block.content}`);
      }
    }
    if (turn.diceCheck?.plan && turn.diceCheck.roll) softContextParts.push(diceBindingBlock(turn.diceCheck.plan, turn.diceCheck.roll));
    softContextParts.push(`## Player Input\n${JSON.stringify(turn.input)}`);
    const availableSoftContext = softContextParts.join("\n\n");
    for (const target of turnUnsafe) unsafeTargets.push({ turn, ...target, availableSoftContext });
    digestRows.push({
      turnId: turn.id,
      source: turn.source,
      genre: turn.genre,
      category: turn.category,
      originalMeasuredBlockTokens: originalTokens,
      softDigestTokens: digestTokens,
      savedTokens: originalTokens - digestTokens,
      savingsFraction: originalTokens ? (originalTokens - digestTokens) / originalTokens : 0,
      substituted,
    });
    totalOriginalTokens += originalTokens;
    totalDigestTokens += digestTokens;
  }

  const judgedRows: unknown[] = [];
  let judgeCostUsd = 0;
  if (!skipJudge) {
    if (!apiKey) throw new Error("GEMINI_API_KEY is required unless --skip-judge is used.");
    for (const target of unsafeTargets) {
      const judged = await judgeDigest(target.turn, target.block, target.digest, target.availableSoftContext);
      judgeCostUsd += judged.costUsd;
      judgedRows.push({
        turnId: target.turn.id,
        category: target.turn.category,
        input: target.turn.input,
        blockType: target.block.type,
        decisionScore: target.priorBlock.decisionScore,
        judgeScore: target.priorBlock.judgeScore,
        digest: target.digest,
        verdict: judged.verdict,
        costUsd: judged.costUsd,
        attempts: judged.attempts,
        discardedQuotes: judged.discardedQuotes,
      });
    }
  }

  const coastal = fixture.turns.filter((turn) => turn.source === "generated-noncombat").sort((a, b) => a.turnNumber - b.turnNumber);
  const cacheRows: unknown[] = [];
  let currentHitTokens = 0;
  let reorderedHitTokens = 0;
  let currentPromptTokens = 0;
  for (let index = 1; index < coastal.length; index += 1) {
    const previous = coastal[index - 1];
    const current = coastal[index];
    const previousExtracted = extractBlocks(previous.preState, previous.input, previous);
    const currentExtracted = extractBlocks(current.preState, current.input, current);
    const previousReordered = volatilityReordered(previousExtracted.fullContext);
    const currentReordered = volatilityReordered(currentExtracted.fullContext);
    const currentHitBytes = lcpBytes(previousExtracted.fullContext, currentExtracted.fullContext);
    const reorderedHitBytes = lcpBytes(previousReordered, currentReordered);
    const currentTokens = estimateTokens(currentExtracted.fullContext);
    const currentHit = Math.floor(currentHitBytes / 4);
    const reorderedHit = Math.floor(reorderedHitBytes / 4);
    const compressionBoundary = current.preState.chapters.length !== previous.preState.chapters.length;
    cacheRows.push({
      transition: `${previous.id} -> ${current.id}`,
      compressionBoundary,
      promptEstimatedTokens: currentTokens,
      currentPrefixBytes: currentHitBytes,
      currentPrefixEstimatedTokens: currentHit,
      currentHitFraction: currentHit / currentTokens,
      reorderedPrefixBytes: reorderedHitBytes,
      reorderedPrefixEstimatedTokens: reorderedHit,
      reorderedHitFraction: reorderedHit / currentTokens,
      incrementalCachedTokens: reorderedHit - currentHit,
    });
    currentHitTokens += currentHit;
    reorderedHitTokens += reorderedHit;
    currentPromptTokens += currentTokens;
  }
  const heliumInputPerMillion = 1.50;
  const cachedInputPerMillion = heliumInputPerMillion / 4;
  const savingsPerCachedMillion = heliumInputPerMillion - cachedInputPerMillion;
  const costSavings = (tokens: number) => tokens * savingsPerCachedMillion / 1_000_000;
  const cacheSummary = {
    transitions: cacheRows.length,
    compressionTransitions: cacheRows.filter((row) => (row as { compressionBoundary?: boolean }).compressionBoundary).length,
    meanPromptEstimatedTokens: currentPromptTokens / cacheRows.length,
    currentHitTokens,
    reorderedHitTokens,
    currentHitFraction: currentHitTokens / currentPromptTokens,
    reorderedHitFraction: reorderedHitTokens / currentPromptTokens,
    incrementalCachedTokens: reorderedHitTokens - currentHitTokens,
    currentCacheSavingsUsd: costSavings(currentHitTokens),
    reorderedCacheSavingsUsd: costSavings(reorderedHitTokens),
    incrementalCacheSavingsUsd: costSavings(reorderedHitTokens - currentHitTokens),
    meanIncrementalCacheSavingsUsdPerTurn: costSavings(reorderedHitTokens - currentHitTokens) / cacheRows.length,
    uncachedInputCostUsdAtHelium: currentPromptTokens * heliumInputPerMillion / 1_000_000,
  };

  const digestSavings = digestRows.map((row) => (row as { savedTokens: number }).savedTokens);
  const softSummary = {
    turns: digestRows.length,
    substitutedBlocks,
    originalMeasuredBlockTokens: totalOriginalTokens,
    softDigestTokens: totalDigestTokens,
    savedTokens: totalOriginalTokens - totalDigestTokens,
    savingsFractionWithinMeasuredBlocks: (totalOriginalTokens - totalDigestTokens) / totalOriginalTokens,
    meanSavedTokensPerTurn: digestSavings.reduce((sum, value) => sum + value, 0) / digestSavings.length,
    medianSavedTokensPerTurn: percentile(digestSavings, 0.5),
    p90SavedTokensPerTurn: percentile(digestSavings, 0.9),
    hardDropSavedTokensFromPriorEval: 28595,
    digestTokenOverheadVsHardDrop: 28595 - (totalOriginalTokens - totalDigestTokens),
  };

  await mkdir(outDir, { recursive: true });
  await writeFile(resultsPath, JSON.stringify({ softSummary, digestRows, unsafeDigestJudgments: judgedRows, cacheSummary, cacheRows, judgeCostUsd }, null, 2));
  console.log(JSON.stringify({ outDir, softSummary, cacheSummary, judgeCostUsd, unsafeTargets: unsafeTargets.length }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
