import { applyLedgerPatch, parseCampaignLedgerPatch, type ApplyLedgerPatchResult, type LedgerRejection } from "../../src/lib/ledger";
import { buildLedgerExtractionPrompt, buildNarrationContext, WORLD_SIMULATION_SYSTEM_PROMPT } from "../../src/lib/prompts";
import { ledgerPatchJsonSchema } from "../../src/lib/geminiClient";
import type { ChatMessage, GameSession } from "../../src/lib/types";
import { generateJsonWithMeter, streamNarrationWithMeter } from "../model-eval/api";

export const LIVE_NARRATION_MODEL = "gemini-helium";
export const LIVE_MECHANICS_MODEL = "gemini-helium";

export interface LivePlaythroughTurn {
  turnNumber: number;
  playerInput: string;
  gmRaw: string;
  extraction: unknown;
  rejected: LedgerRejection[];
  extractedAt: string;
  costUsd: number;
}

function stripGmTick(text: string): string {
  return text.replace(/<gm_tick>[\s\S]*?<\/gm_tick>/g, "").trim();
}

export async function playLiveTurn({ apiKey, session, playerInput, diceBinding }: {
  apiKey: string;
  session: GameSession;
  playerInput: string;
  diceBinding?: string;
}): Promise<LivePlaythroughTurn & { applied: ApplyLedgerPatchResult }> {
  const turnNumber = session.turnCount + 1;
  const narration = await streamNarrationWithMeter({
    apiKey,
    model: LIVE_NARRATION_MODEL,
    thinking: "LOW",
    systemInstruction: WORLD_SIMULATION_SYSTEM_PROMPT,
    prompt: buildNarrationContext(session, playerInput, false, diceBinding ? { diceBinding } : {}),
  });
  const extraction = await generateJsonWithMeter({
    apiKey,
    model: LIVE_MECHANICS_MODEL,
    thinking: "MINIMAL",
    contents: buildLedgerExtractionPrompt(session, narration.text, playerInput),
    schema: ledgerPatchJsonSchema,
  });
  const patch = parseCampaignLedgerPatch(extraction.value);
  const extractedAt = new Date().toISOString();
  const applied = applyLedgerPatch({ characterFacts: session.characterFacts, ledger: session.ledger }, patch, turnNumber, extractedAt);
  return {
    turnNumber,
    playerInput,
    gmRaw: narration.text,
    extraction: extraction.value,
    rejected: applied.rejected,
    extractedAt,
    costUsd: narration.costUsd + extraction.costUsd,
    applied,
  };
}

export function commitLiveTurn(session: GameSession, turn: LivePlaythroughTurn & { applied: ApplyLedgerPatchResult }): GameSession {
  const createdAt = new Date().toISOString();
  const playerMessage: ChatMessage = {
    id: `replay-p${turn.turnNumber}`,
    role: "player",
    rawText: turn.playerInput,
    prose: "",
    createdAt,
    turnNumber: turn.turnNumber,
  };
  const gmMessage: ChatMessage = {
    id: `replay-g${turn.turnNumber}`,
    role: "gm",
    rawText: turn.gmRaw,
    prose: stripGmTick(turn.gmRaw),
    createdAt,
    turnNumber: turn.turnNumber,
  };
  return {
    ...session,
    characterFacts: turn.applied.characterFacts,
    ledger: turn.applied.ledger,
    activeMessages: [...session.activeMessages, playerMessage, gmMessage].slice(-12),
    turnCount: turn.turnNumber,
    updatedAt: createdAt,
  };
}
