import { describe, expect, it } from "vitest";
import { deriveRelationship, relationshipStanceLine } from "./relationships";
import { createEmptyCampaignLedger, type CampaignLedger, type JournalEntry } from "./types";

function entry(partial: Partial<JournalEntry> & { id: string; turnNumber: number; text: string }): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: ["pc", "greta"], informedIds: [],
    importance: 1, tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: new Date().toISOString(),
    ...partial,
  };
}

function sessionWith(entries: JournalEntry[]): { ledger: CampaignLedger } {
  return { ledger: { ...createEmptyCampaignLedger(), journal: entries } };
}

describe("deriveRelationship", () => {
  it("starts neutral with no history", () => {
    const report = deriveRelationship(sessionWith([]), "greta");
    expect(report.axes).toEqual({ trust: 0, warmth: 0, respectFear: 0 });
    expect(report.tiers.trust.key).toBe("neutral");
  });

  it("accumulates trust from promises and secrets", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, kind: "promise", text: "Rook promised Greta to cover her next payment", importance: 2 }),
      entry({ id: "2", turnNumber: 2, kind: "secret", text: "Rook confessed his secret guilt to Greta in confidence", importance: 3 }),
    ]), "greta");
    expect(report.axes.trust).toBeGreaterThan(3);
  });

  it("drops trust on betrayal", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook lied to Greta about the stolen silver", importance: 2 }),
    ]), "greta");
    expect(report.axes.trust).toBeLessThan(0);
  });

  it("decays repeated similar gestures — anti-grind", () => {
    const first = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a gift of rare wine", importance: 1 }),
    ]), "greta");
    const repeated = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a gift of rare wine", importance: 1 }),
      entry({ id: "2", turnNumber: 2, text: "Rook gave Greta a gift of rare wine again", importance: 1 }),
      entry({ id: "3", turnNumber: 3, text: "Rook gave Greta another gift of rare wine", importance: 1 }),
    ]), "greta");
    // three repetitions must be worth far less than 3x a single one
    expect(repeated.axes.warmth).toBeLessThan(first.axes.warmth * 2);
    expect(repeated.axes.warmth).toBeGreaterThan(first.axes.warmth);
  });

  it("is deterministic — same journal, same scores", () => {
    const entries = [
      entry({ id: "1", turnNumber: 1, text: "Rook swore an oath to protect Odile's ledger", kind: "promise", importance: 2 }),
      entry({ id: "2", turnNumber: 2, text: "Greta laughed at Rook's joke over shared a drink", kind: "joke" }),
    ];
    expect(deriveRelationship(sessionWith(entries), "greta")).toEqual(deriveRelationship(sessionWith(entries), "greta"));
  });

  it("ignores superseded entries", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a generous gift", status: "superseded", importance: 3 }),
    ]), "greta");
    expect(report.axes.warmth).toBe(0);
  });

  it("progresses through tiers as scores grow", () => {
    const entries = Array.from({ length: 6 }, (_, index) => entry({
      id: `${index}`, turnNumber: index + 1, importance: 3,
      text: [
        "Rook kept his word and delivered the ledger as promised",
        "Rook confessed his involvement with the guild in honest confidence",
        "Rook swore an oath to stand by Greta against the taxman",
        "Rook honored his promise to repair the roof faithfully",
        "Rook trusted Greta with the location of the hidden cache in secret",
        "Rook upheld his vow and testified truthfully for Greta",
      ][index],
    }));
    const report = deriveRelationship(sessionWith(entries), "greta");
    expect(["trusted", "confidant", "familiar"]).toContain(report.tiers.trust.key);
    expect(report.tiers.trust.progress).toBeGreaterThanOrEqual(0);
    expect(report.tiers.trust.progress).toBeLessThanOrEqual(1);
  });

  it("respect/fear rises on intimidation and defeat", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook overpowered the thug and Odile watched in fear and awe", witnessIds: ["pc", "odile"], importance: 2 }),
    ]), "odile");
    expect(report.axes.respectFear).toBeGreaterThan(0);
  });

  it("exposes driving memories", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook swore an oath to protect Greta", kind: "promise", importance: 2 }),
    ]), "greta");
    expect(report.drivers.trust.length).toBeGreaterThan(0);
  });
});

describe("relationshipStanceLine", () => {
  it("produces compact planner guidance", () => {
    const line = relationshipStanceLine(sessionWith([]), "greta", "Greta");
    expect(line).toContain("Greta");
    expect(line).toContain("trust");
  });
});
