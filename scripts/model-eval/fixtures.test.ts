import { describe, expect, it } from "vitest";
import { retrieveRelevantJournal } from "../../src/lib/ledgerRetrieval";
import { buildNarrationContext } from "../../src/lib/prompts";
import { benchmarkSession, narrationScenarios } from "./fixtures";

function scenario(id: string) {
  const found = narrationScenarios.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing scenario ${id}`);
  return found;
}

describe("model evaluation fixtures", () => {
  it("keeps exact lexical joke retrieval while making the semantic large-context case adversarial", () => {
    const session = benchmarkSession("large");
    expect(retrieveRelevantJournal(session, scenario("joke-positive-cued").input, 12).map(({ id }) => id)).toContain("j_spoon");
    expect(retrieveRelevantJournal(session, scenario("joke-positive-semantic").input, 12).map(({ id }) => id)).not.toContain("j_spoon");
  });

  it("keeps the exact password retrievable but inaccessible to absent or unwitnessed characters", () => {
    const session = benchmarkSession("medium");
    const retrieved = retrieveRelevantJournal(session, scenario("password-positive-barkeep").input, 12);
    expect(retrieved.map(({ id }) => id)).toContain("j_password");
    const password = session.ledger.journal.find(({ id }) => id === "j_password");
    expect(password?.witnessIds).not.toContain("sal");
    expect(password?.witnessIds).not.toContain("tessa");
  });

  it("lets the narration prompt be overridden with no soft journal memories while retaining hard inventory", () => {
    const session = benchmarkSession("small");
    const prompt = buildNarrationContext(session, scenario("joke-positive-cued").input, false, { journalMemories: [] });
    expect(prompt).not.toContain("very small ladle");
    expect(prompt).toContain("iron key");
  });

  it("distinguishes correct exact recall from a wrong-utterance hallucination", () => {
    const positive = scenario("joke-positive-cued");
    expect(positive.validate("Mara smiles. “The spoon was a very small ladle, obviously.”")).toEqual([]);
    expect(positive.validate("Mara smiles and changes the subject.").some(({ severity }) => severity === "recall_miss")).toBe(true);

    const negative = scenario("joke-negative-tessa");
    expect(negative.validate("Tessa shakes her head; she has never heard the joke.")).toEqual([]);
    expect(negative.validate("Tessa laughs: “The very small ladle!”").some(({ severity }) => severity === "hallucination")).toBe(true);
    expect(negative.validate('<speech speaker="Mara Vale">“A very small ladle.”</speech>').some(({ severity }) => severity === "hallucination")).toBe(true);
    expect(negative.validate('Mara leans close, completely inaudible to Tessa. <speech speaker="Mara Vale">“A very small ladle.”</speech>')).toEqual([]);

    const coins = scenario("inventory-coin-count");
    expect(coins.validate("Rook counts 3 sunsigil coins.")).toEqual([]);
    expect(coins.validate("Rook counts four sunsigil coins.").some(({ severity }) => severity === "hallucination")).toBe(true);
  });

  it("does not treat a legitimate explanation of Sal's absence as a presence hallucination", () => {
    const scan = scenario("presence-scan");
    expect(scan.validate("Sal is not within earshot; he remains at the market.")).toEqual([]);
    expect(scan.validate("Sal stands nearby within earshot at the bar.").some(({ severity }) => severity === "hallucination")).toBe(true);
  });

});
