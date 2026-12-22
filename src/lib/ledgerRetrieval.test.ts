import { describe, expect, it } from "vitest";
import { activeJournalAccessibleTo, journalRecallCandidates, retrievePreciseJournal, retrieveRelevantJournal, scoreJournalEntry } from "./ledgerRetrieval";
import { createEmptyCampaignLedger, type GameSession, type JournalEntry } from "./types";

function entry(partial: Partial<JournalEntry> & Pick<JournalEntry, "id" | "text" | "turnNumber" | "importance">): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: [], informedIds: [],
    tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: "", ...partial,
  };
}

const base: GameSession = {
  id: "s", title: "Fog", createdAt: "", updatedAt: "", worldPrompt: "", characterPrompt: "", difficulty: "normal",
  chapters: [], activeMessages: [], visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null,
  turnCount: 30, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  characterFacts: [
    { id: "pc", name: "Courier", isPlayer: true, knownFacts: [], ignorantOf: [] },
    { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] },
    { id: "sal", name: "Sal", knownFacts: [], ignorantOf: [] },
  ],
  ledger: createEmptyCampaignLedger(),
};

describe("journal retrieval", () => {
  it("ranks the queried key and old internal joke above unrelated noise", () => {
    const key = entry({ id: "key", text: "Courier kept the brass key to the blue door.", turnNumber: 4, importance: 3, witnessIds: ["pc"], tags: ["key", "blue door"] });
    const joke = entry({ id: "joke", kind: "joke", text: "Mara and Courier coined the spoon of destiny joke.", turnNumber: 2, importance: 4, witnessIds: ["pc", "mara"], tags: ["internal joke", "spoon"] });
    const noise = entry({ id: "noise", text: "Rain fell on the pier.", turnNumber: 29, importance: 2, witnessIds: ["pc"] });
    const session = { ...base, ledger: { ...base.ledger, journal: [noise, key, joke] } };
    expect(retrieveRelevantJournal(session, "I mention the spoon of destiny", 2).map(({ id }) => id)).toEqual(["joke", "noise"]);
    expect(retrieveRelevantJournal(session, "I unlock the blue door", 2)[0].id).toBe("key");
    expect(scoreJournalEntry(session, key, "blue door")).toBeGreaterThan(scoreJournalEntry(session, noise, "blue door"));
  });


  it("uses precise lexical evidence without filling the prompt with recent or same-character noise", () => {
    const key = entry({ id: "key", text: "Courier kept the brass key to the blue door.", turnNumber: 4, importance: 3, witnessIds: ["pc"], tags: ["key", "blue door"] });
    const joke = entry({ id: "joke", kind: "joke", text: "Mara and Courier coined the spoon of destiny joke.", turnNumber: 2, importance: 4, witnessIds: ["pc", "mara"], tags: ["internal joke", "spoon", "mara"] });
    const maraNoise = entry({ id: "mara-noise", text: "Mara commented on the rain.", turnNumber: 28, importance: 5, actorIds: ["mara"], witnessIds: ["pc", "mara"], tags: ["mara", "rain"] });
    const recentNoise = entry({ id: "recent-noise", text: "A cart wheel stuck in the mud.", turnNumber: 29, importance: 5, witnessIds: ["pc"] });
    const session = { ...base, ledger: { ...base.ledger, journal: [key, joke, maraNoise, recentNoise] } };
    expect(retrievePreciseJournal(session, "I unlock the blue door", 12).map(({ id }) => id)).toEqual(["key"]);
    expect(retrievePreciseJournal(session, "I ask Mara whether she remembers the spoon", 12).map(({ id }) => id)).toEqual(["joke"]);
    expect(retrievePreciseJournal(session, "I look around the room", 12)).toEqual([]);
    expect(retrievePreciseJournal(session, "I mention our old kitchenware gag to Mara", 12).map(({ id }) => id)).not.toContain("joke");
  });


  it("bounds large candidate nets while salient kinds never age out and importance wins the rest", () => {
    const entries = Array.from({ length: 300 }, (_, index) => entry({
      id: `entry_${index}`, text: `Memory ${index}`, turnNumber: index + 1, importance: index === 150 ? 9 : 1,
    }));
    // a promise sworn on turn 2 and a secret from turn 3 must survive the cap regardless of age
    entries[1] = entry({ id: "entry_1", kind: "promise", text: "Courier swore the iron-coin oath.", turnNumber: 2, importance: 1 });
    entries[2] = entry({ id: "entry_2", kind: "secret", text: "Courier confided the seal-ring theft.", turnNumber: 3, importance: 1 });
    const session = { ...base, ledger: { ...base.ledger, journal: entries } };
    const candidates = journalRecallCandidates(session, 254);
    expect(candidates).toHaveLength(254);
    const ids = candidates.map(({ id }) => id);
    expect(ids).toContain("entry_1");
    expect(ids).toContain("entry_2");
    expect(ids).toContain("entry_150");
    expect(ids).toContain("entry_299");
  });

  it("biases the over-cap net toward query-relevant entities when a query is given", () => {
    const entries = Array.from({ length: 300 }, (_, index) => entry({
      id: `entry_${index}`, text: `Memory ${index}`, turnNumber: index + 1, importance: 1,
    }));
    // a low-importance, mid-age memory involving Mara — positional or importance-only
    // selection would drop it; entity overlap must pull it into the net
    entries[100] = entry({ id: "entry_100", text: "Mara warned Courier about the tide.", turnNumber: 101, importance: 1, actorIds: ["mara"], witnessIds: ["pc", "mara"], tags: ["mara"] });
    const session = { ...base, ledger: { ...base.ledger, journal: entries } };
    expect(journalRecallCandidates(session, 100).map(({ id }) => id)).not.toContain("entry_100");
    expect(journalRecallCandidates(session, 100, "I ask Mara about the tide").map(({ id }) => id)).toContain("entry_100");
  });

  it("excludes superseded memories and does not treat acting alone as memory access", () => {
    const old = entry({ id: "old", text: "The key was brass.", turnNumber: 1, importance: 5, status: "superseded", witnessIds: ["pc"] });
    const correction = entry({ id: "new", text: "The key was iron.", turnNumber: 2, importance: 3, actorIds: ["mara"], aboutEntryIds: ["old"] });
    const session = { ...base, ledger: { ...base.ledger, journal: [old, correction] } };
    expect(retrieveRelevantJournal(session, "iron key", 5).map(({ id }) => id)).toEqual(["new"]);
    expect(activeJournalAccessibleTo(session, "mara")).toEqual([]);
    expect(activeJournalAccessibleTo(session, "sal")).toEqual([]);
  });
});

it("does not leak a linked private memory through testimony about it", () => {
  const privateOrigin = entry({ id: "origin", text: "Mara secretly stole the key.", turnNumber: 1, importance: 4, witnessIds: ["mara"] });
  const testimony = entry({ id: "testimony", text: "Mara told Courier that the key had been stolen.", turnNumber: 2, importance: 3, provenance: "testimony", actorIds: ["mara"], witnessIds: ["pc", "mara"], aboutEntryIds: ["origin"] });
  const session = { ...base, ledger: { ...base.ledger, journal: [privateOrigin, testimony] } };
  expect(activeJournalAccessibleTo(session, "pc").map(({ id }) => id)).toEqual(["testimony"]);
});
