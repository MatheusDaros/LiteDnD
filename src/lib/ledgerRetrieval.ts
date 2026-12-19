import { createCharacterMatcher } from "./characterLinks";
import type { GameSession, JournalEntry } from "./types";

const stopWords = new Set(["the", "and", "for", "with", "that", "this", "you", "your", "yours", "are", "was", "were", "have", "has", "had", "but", "not", "what", "when", "where", "who", "why", "how", "into", "from", "they", "them", "their", "our", "out", "all", "any", "can", "could", "would", "should"]);

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((token) => token.length > 2 && !stopWords.has(token)));
}

function memoryText(entry: JournalEntry): string {
  return `${entry.text} ${entry.tags.join(" ")}`;
}

export function journalEntryAccessibleTo(entry: JournalEntry, characterId: string): boolean {
  return entry.actorIds.includes(characterId) || entry.witnessIds.includes(characterId) || entry.informedIds.includes(characterId);
}

function mentionedCharacterIds(session: GameSession, queryText: string): Set<string> {
  return new Set(createCharacterMatcher(session.characterFacts)(queryText).flatMap((part) => part.characterId ? [part.characterId] : []));
}

export function scoreJournalEntry(session: GameSession, entry: JournalEntry, queryText: string, mentioned = mentionedCharacterIds(session, queryText)): number {
  const queryTokens = tokens(queryText);
  const memoryTokens = tokens(memoryText(entry));
  const overlap = [...queryTokens].filter((token) => memoryTokens.has(token)).length;
  const tagPhraseHits = entry.tags.filter((tag) => tag.length > 2 && queryText.toLowerCase().includes(tag.toLowerCase())).length;
  const entityHits = [...entry.actorIds, ...entry.witnessIds, ...entry.informedIds].filter((id) => mentioned.has(id)).length;
  const age = Math.max(0, session.turnCount - entry.turnNumber);
  const recency = 2 * Math.pow(0.5, age / 12);
  const relevance = Math.min(20, overlap * 1.5 + tagPhraseHits * 5 + entityHits * 2.5);
  return entry.importance * 0.6 + recency + relevance;
}

export function retrieveRelevantJournal(session: GameSession, queryText: string, limit = 12): JournalEntry[] {
  const active = session.ledger.journal.filter(({ status }) => status === "active");
  const recent = new Set(active.slice(-3).map(({ id }) => id));
  const mentioned = mentionedCharacterIds(session, queryText);
  return active
    .map((entry) => ({ entry, score: scoreJournalEntry(session, entry, queryText, mentioned) + (recent.has(entry.id) ? 1.5 : 0) }))
    .sort((a, b) => b.score - a.score || b.entry.turnNumber - a.entry.turnNumber)
    .slice(0, Math.max(0, limit))
    .map(({ entry }) => entry);
}

export function activeJournalAccessibleTo(session: GameSession, characterId: string): JournalEntry[] {
  return session.ledger.journal
    .filter((entry) => entry.status === "active" && journalEntryAccessibleTo(entry, characterId))
    .sort((a, b) => a.turnNumber - b.turnNumber);
}
