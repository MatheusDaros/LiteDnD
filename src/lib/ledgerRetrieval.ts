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
  return entry.witnessIds.includes(characterId) || entry.informedIds.includes(characterId);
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

export function retrievePreciseJournal(session: GameSession, queryText: string, limit = 12): JournalEntry[] {
  const active = session.ledger.journal.filter(({ status }) => status === "active").sort((a, b) => a.turnNumber - b.turnNumber);
  const mentioned = mentionedCharacterIds(session, queryText);
  const queryTokens = tokens(queryText);
  const characterNameTokens = new Set(session.characterFacts.flatMap(({ name }) => [...tokens(name)]));
  return active
    .map((entry) => {
      const memoryTokens = tokens(memoryText(entry));
      const overlap = [...queryTokens].filter((token) => memoryTokens.has(token)).length;
      const topicalTags = entry.tags.filter((tag) => ![...tokens(tag)].some((token) => characterNameTokens.has(token)));
      const tagPhraseHits = topicalTags.filter((tag) => tag.length > 2 && queryText.toLowerCase().includes(tag.toLowerCase())).length;
      const directlyRelevant = overlap >= 2 || tagPhraseHits > 0;
      return {
        entry,
        score: scoreJournalEntry(session, entry, queryText, mentioned),
        include: directlyRelevant,
      };
    })
    .filter(({ include }) => include)
    .sort((a, b) => b.score - a.score || b.entry.turnNumber - a.entry.turnNumber)
    .slice(0, Math.max(0, limit))
    .map(({ entry }) => entry);
}

// kinds whose whole point is resurfacing long after they land: a sworn promise, a
// confided secret, a shared joke. these never age out of the candidate net — ambient
// events decay, commitments do not
const SALIENT_KINDS = new Set(["promise", "secret", "joke"]);

export function recallMentionedCharacterIds(session: GameSession, queryText: string): Set<string> {
  return mentionedCharacterIds(session, queryText);
}

export function journalRecallCandidates(session: GameSession, cap = 254, queryText?: string): JournalEntry[] {
  const active = session.ledger.journal
    .filter(({ status }) => status === "active")
    .sort((a, b) => a.turnNumber - b.turnNumber);
  if (active.length <= cap) return active;
  const selected = new Map<string, JournalEntry>();
  // salient kinds are always in the net regardless of age or query — but the cap is
  // hard: commitments crowd out everything only up to a bounded share, newest and most
  // important first, and never beyond the cap itself
  const salientBudget = Math.max(1, Math.floor(cap / 2));
  const salients = active
    .filter((entry) => SALIENT_KINDS.has(entry.kind))
    .sort((a, b) => b.importance - a.importance || b.turnNumber - a.turnNumber)
    .slice(0, salientBudget);
  for (const entry of salients) selected.set(entry.id, entry);
  // the remainder of the net is deliberately generous deterministic relevance:
  // entity overlap, token/tag match, importance, recency — recall errors should be
  // false positives the GM ignores, never needles it never sees
  const scored = active.map((entry) => ({
    entry,
    score: queryText !== undefined
      ? scoreJournalEntry(session, entry, queryText)
      : entry.importance + 2 * Math.pow(0.5, Math.max(0, session.turnCount - entry.turnNumber) / 12),
  })).sort((a, b) => b.score - a.score || b.entry.turnNumber - a.entry.turnNumber);
  for (const { entry } of scored) {
    if (selected.size >= cap) break;
    selected.set(entry.id, entry);
  }
  return [...selected.values()].sort((a, b) => a.turnNumber - b.turnNumber);
}

export function activeJournalAccessibleTo(session: GameSession, characterId: string): JournalEntry[] {
  return session.ledger.journal
    .filter((entry) => entry.status === "active" && journalEntryAccessibleTo(entry, characterId))
    .sort((a, b) => a.turnNumber - b.turnNumber);
}
