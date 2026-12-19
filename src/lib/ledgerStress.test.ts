import { describe, expect, it } from "vitest";
import { buildNarrationContext } from "./prompts";
import { activeJournalAccessibleTo, retrieveRelevantJournal } from "./ledgerRetrieval";
import { stressSession } from "./ledgerStressFixture";

const exactQuery = "I ask Mara whether she remembers the very small ladle joke, then whisper the cellar password.";

describe("ledger retrieval stress scenarios", () => {
  it.each([
    ["small", 12, 4, 4],
    ["medium", 80, 16, 20],
    ["large", 240, 48, 60],
  ] as const)("keeps hard facts and ranked recall stable in a %s context", (_label, journalSize, activeTurns, npcCount) => {
    const session = stressSession(journalSize, activeTurns, npcCount);
    const retrieved = retrieveRelevantJournal(session, exactQuery, 12);
    expect(retrieved.map(({ id }) => id)).toContain("j_spoon");
    expect(retrieved.map(({ id }) => id)).toContain("j_password");
    expect(activeJournalAccessibleTo(session, "sal").map(({ id }) => id)).not.toContain("j_password");

    const prompt = buildNarrationContext(session, exactQuery, false);
    expect(prompt).toContain("iron key");
    expect(prompt).toContain("very small ladle");
    expect(prompt).not.toContain("stored crate 89");
  });

  it("retrieves an old joke through search tags when the player paraphrases it", () => {
    const session = stressSession(240, 48, 60);
    const retrieved = retrieveRelevantJournal(session, "I ask Mara about our old utensil joke.", 12);
    expect(retrieved.map(({ id }) => id)).toContain("j_spoon");
  });
});
