// Shared bounded projections of session state for generation prompts.
// Planner, gate, and dialogue calls use these slices where they need the same
// capped view; larger narration and extraction assemblies remain in prompts.ts.
import { stripDialogueMarkup } from "./dialogue";
import { withoutVectorFooter } from "./parser";
import type { CharacterFacts, GameSession } from "./types";

/** World settings are the only law for possibility judgments; planner and gate
 *  calls read their bounded world view through here. */
export function worldSlice(session: GameSession, cap = 4000): string {
  return session.worldPrompt.slice(0, cap);
}

export function characterSetupSlice(session: GameSession, cap = 1400): string {
  return session.characterPrompt.slice(0, cap);
}

export function sceneSlice(session: GameSession, cap = 900): string {
  return session.currentSceneLabel.slice(0, cap);
}

/** Everything on the card that shapes behaviour; the private past stays out of turn prompts. */
export function characterCardPayload(character: CharacterFacts) {
  if (!character.characterCard) return undefined;
  const { lesson, wantAndFear, attention, reactions, talk, contradiction, selfControl } = character.characterCard;
  return { lesson, wantAndFear, attention, reactions, talk, contradiction, selfControl };
}

/** The identity payload for one character when a generation call includes its
 *  identity card. Character card and agenda always travel with the character so their
 *  voice and motives can never drift between context slices. Knowledge fields are
 *  included only when the caller has established scene relevance. */
export function identityPayload(character: CharacterFacts, includeKnowledge: boolean) {
  return {
    id: character.id,
    name: character.name,
    role: character.role,
    isPlayer: character.isPlayer,
    characterCard: characterCardPayload(character),
    ...(character.isPlayer ? {} : { agenda: character.agenda }),
    knownFacts: includeKnowledge ? character.knownFacts : [],
    ignorantOf: includeKnowledge ? character.ignorantOf : [],
    visualAnchor: includeKnowledge ? character.visualAnchor : undefined,
    healthState: character.healthState,
    conditions: character.conditions,
  };
}

export function transcriptSlice(session: GameSession, count: number, capPerMessage: number): { role: string; turnNumber?: number; text: string }[] {
  return session.activeMessages.slice(-count).map(({ role, turnNumber, rawText }) => ({
    role, turnNumber, text: stripDialogueMarkup(role === "gm" ? withoutVectorFooter(rawText) : rawText).slice(0, capPerMessage),
  }));
}

export function playerInventorySlice(session: GameSession) {
  return session.ledger.inventory
    .filter((item) => item.holder.type === "player")
    .map(({ id, name, quantity, state }) => ({ id, name, quantity, state }));
}

export function recentJournalTopicsSlice(session: GameSession, count = 4, cap = 160): string[] {
  return session.ledger.journal.slice(-count).map((entry) => entry.text.slice(0, cap));
}
