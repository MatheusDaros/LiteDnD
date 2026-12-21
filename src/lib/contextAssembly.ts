// Unified context assembly: the single owner of "what a generation call sees".
// Every prompt builder — narration, dialogue, gate, planner, extraction — derives
// its slices through these functions so that shared invariants live in exactly one
// place: the world is always the law, an NPC's identity card always travels with
// them, and knowledge gating is always enforced the same way.
import { stripDialogueMarkup } from "./dialogue";
import type { CharacterFacts, GameSession } from "./types";

/** World settings are the only law for possibility judgments; every generation
 *  that reasons about the world reads them through here. */
export function worldSlice(session: GameSession, cap = 4000): string {
  return session.worldPrompt.slice(0, cap);
}

export function characterSetupSlice(session: GameSession, cap = 1400): string {
  return session.characterPrompt.slice(0, cap);
}

export function sceneSlice(session: GameSession, cap = 900): string {
  return session.currentSceneLabel.slice(0, cap);
}

/** The identity payload for one character — the canonical shape every generation
 *  call receives. Voice card and agenda always travel with the character so their
 *  voice and motives can never drift between context slices. Knowledge fields are
 *  included only when the caller has established scene relevance. */
export function identityPayload(character: CharacterFacts, includeKnowledge: boolean) {
  return {
    id: character.id,
    name: character.name,
    role: character.role,
    isPlayer: character.isPlayer,
    voiceCard: character.voiceCard,
    ...(character.isPlayer ? {} : { agenda: character.agenda }),
    knownFacts: includeKnowledge ? character.knownFacts : [],
    ignorantOf: includeKnowledge ? character.ignorantOf : [],
    visualAnchor: includeKnowledge ? character.visualAnchor : undefined,
  };
}

export function transcriptSlice(session: GameSession, count: number, capPerMessage: number): { role: string; turnNumber?: number; text: string }[] {
  return session.activeMessages.slice(-count).map(({ role, turnNumber, rawText }) => ({
    role, turnNumber, text: stripDialogueMarkup(rawText).slice(0, capPerMessage),
  }));
}

export function playerInventorySlice(session: GameSession) {
  return session.ledger.inventory
    .filter((item) => item.holder.type === "player")
    .map(({ id, name, quantity, state }) => ({ id, name, quantity, state }));
}

export function presentCharactersSlice(session: GameSession, includeKnowledge: boolean, matcher?: (text: string) => { characterId?: string }[], queryText = "") {
  const mentioned = new Set(matcher ? matcher(queryText).flatMap((part) => part.characterId ? [part.characterId] : []) : []);
  return session.characterFacts
    .filter((character) => character.isPlayer || character.presentInScene === true || mentioned.has(character.id))
    .map((character) => ({
      ...identityPayload(character, includeKnowledge),
      location: character.locationId,
      presentInScene: character.presentInScene,
    }));
}

export function recentJournalTopicsSlice(session: GameSession, count = 4, cap = 160): string[] {
  return session.ledger.journal.slice(-count).map((entry) => entry.text.slice(0, cap));
}
