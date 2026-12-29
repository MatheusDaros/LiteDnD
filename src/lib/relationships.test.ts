import { describe, expect, it } from "vitest";
import { deriveRelationship, meterPosition, relationshipStanceLine, tiersFor } from "./relationships";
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
    expect(report.moments).toEqual([]);
  });

  it("accumulates trust from promises and secrets", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, kind: "promise", text: "Rook kept his promise to cover Greta's payment", importance: 2, socialImpact: { targets: [{ id: "greta", trust: 1.5 }] } }),
      entry({ id: "2", turnNumber: 2, kind: "secret", text: "Rook confessed his secret guilt to Greta in confidence", importance: 3, socialImpact: { targets: [{ id: "greta", trust: 2, warmth: 1 }] } }),
    ]), "greta");
    expect(report.axes.trust).toBeGreaterThan(3);
  });

  it("drops trust on betrayal", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook lied to Greta about the stolen silver", importance: 2, socialImpact: { targets: [{ id: "greta", trust: -1.5, warmth: -1 }] } }),
    ]), "greta");
    expect(report.axes.trust).toBeLessThan(0);
  });

  it("accumulates exactly what extraction judged — the reducer is neutral on repetition", () => {
    // repetition dilution is extraction's contextual judgment (it sees the history and
    // magnitudes down repeated hollow gestures itself); the reducer must not second-guess
    // with fixed decay, or context-rich judgments get flattened by a rule with no context
    const repeated = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a gift of rare wine", importance: 1, socialImpact: { targets: [{ id: "greta", warmth: 1 }] } }),
      entry({ id: "2", turnNumber: 2, text: "Rook gave Greta a gift of rare wine again", importance: 1, socialImpact: { targets: [{ id: "greta", warmth: 0.2 }] } }),
      entry({ id: "3", turnNumber: 3, text: "Rook gave Greta another gift of rare wine", importance: 1, socialImpact: { targets: [{ id: "greta", warmth: 0 }] } }),
    ]), "greta");
    expect(repeated.axes.warmth).toBeCloseTo(1.2);
  });

  it("is deterministic — same journal, same scores", () => {
    const entries = [
      entry({ id: "1", turnNumber: 1, text: "Rook swore an oath to protect Greta's ledger", kind: "promise", importance: 2, socialImpact: { targets: [{ id: "greta", trust: 1 }] } }),
      entry({ id: "2", turnNumber: 2, text: "Greta laughed at Rook's joke over a shared drink", kind: "joke", socialImpact: { targets: [{ id: "greta", warmth: 0.5 }] } }),
    ];
    expect(deriveRelationship(sessionWith(entries), "greta")).toEqual(deriveRelationship(sessionWith(entries), "greta"));
  });

  it("ignores superseded entries", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a generous gift", status: "superseded", importance: 3, socialImpact: { targets: [{ id: "greta", warmth: 2 }] } }),
    ]), "greta");
    expect(report.axes.warmth).toBe(0);
    expect(report.moments).toEqual([]);
  });

  it("lists active nonzero moments newest first, then by reverse journal order", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "older", turnNumber: 2, text: "An older moment", socialImpact: { targets: [{ id: "greta", trust: 1 }] } }),
      entry({ id: "same-turn-earlier", turnNumber: 7, text: "An earlier moment on this turn", socialImpact: { targets: [{ id: "greta", warmth: 0.5 }] } }),
      entry({ id: "same-turn-later", turnNumber: 7, text: "A later moment on this turn", socialImpact: { targets: [{ id: "greta", respectFear: -0.5 }] } }),
      entry({ id: "newest", turnNumber: 8, text: "The newest moment", socialImpact: { targets: [{ id: "greta", warmth: -0.5 }] } }),
    ]), "greta");
    expect(report.moments).toEqual([
      { entryId: "newest", turnNumber: 8, text: "The newest moment", deltas: { warmth: -0.5 } },
      { entryId: "same-turn-later", turnNumber: 7, text: "A later moment on this turn", deltas: { respectFear: -0.5 } },
      { entryId: "same-turn-earlier", turnNumber: 7, text: "An earlier moment on this turn", deltas: { warmth: 0.5 } },
      { entryId: "older", turnNumber: 2, text: "An older moment", deltas: { trust: 1 } },
    ]);
  });

  it("omits zero and absent deltas and excludes entries with no movement", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "zeros", turnNumber: 1, text: "No movement", socialImpact: { targets: [{ id: "greta", trust: 0, warmth: 0, respectFear: 0 }] } }),
      entry({ id: "absent", turnNumber: 2, text: "No recorded movement", socialImpact: { targets: [{ id: "greta" }] } }),
      entry({ id: "partial", turnNumber: 3, text: "A small change", socialImpact: { targets: [{ id: "greta", trust: 0, warmth: -0.5 }] } }),
    ]), "greta");
    expect(report.moments).toEqual([
      { entryId: "partial", turnNumber: 3, text: "A small change", deltas: { warmth: -0.5 } },
    ]);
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
      socialImpact: { targets: [{ id: "greta", trust: 1.5 }] },
    }));
    const report = deriveRelationship(sessionWith(entries), "greta");
    expect(["trusted", "confidant", "familiar"]).toContain(report.tiers.trust.key);
    expect(report.tiers.trust.progress).toBeGreaterThanOrEqual(0);
    expect(report.tiers.trust.progress).toBeLessThanOrEqual(1);
  });

  it("respect/fear rises on intimidation and defeat", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook overpowered the thug and Odile watched in fear and awe", witnessIds: ["pc", "odile"], importance: 2, socialImpact: { targets: [{ id: "odile", respectFear: 1.5 }] } }),
    ]), "odile");
    expect(report.axes.respectFear).toBeGreaterThan(0);
  });

  it("exposes driving memories", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook swore an oath to protect Greta", kind: "promise", importance: 2, socialImpact: { targets: [{ id: "greta", trust: 1.5 }] } }),
    ]), "greta");
    expect(report.drivers.trust.length).toBeGreaterThan(0);
  });

  it("never moves uninvolved characters — events targeting one NPC do not contaminate another", () => {
    const entries = [
      entry({ id: "1", turnNumber: 1, text: "Rook gave Greta a generous gift", witnessIds: ["pc", "greta"], importance: 2, socialImpact: { targets: [{ id: "greta", warmth: 2 }] } }),
      entry({ id: "2", turnNumber: 2, text: "Rook confessed his guilt to Greta", witnessIds: ["pc", "greta"], importance: 2, socialImpact: { targets: [{ id: "greta", trust: 2 }] } }),
    ];
    const odile = deriveRelationship(sessionWith(entries), "odile");
    expect(odile.axes).toEqual({ trust: 0, warmth: 0, respectFear: 0 });
    expect(odile.moments).toEqual([]);
  });

  it("witnesses are unmoved unless extraction explicitly targets them", () => {
    // how much witnessing an act shapes a bystander's opinion is contextual judgment —
    // extraction includes the witness in targetIds with a magnitude when it judges the
    // witness was moved; mere presence in witnessIds means perception, not impact
    const watcher = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook broke his oath to the guildmaster while Odile watched", witnessIds: ["pc", "odile"], importance: 2, socialImpact: { targets: [{ id: "greta", trust: -2 }] } }),
    ]), "odile");
    expect(watcher.axes.trust).toBe(0);
    expect(watcher.moments).toEqual([]);
    const movedWatcher = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Rook broke his oath to the guildmaster while Odile watched", witnessIds: ["pc", "odile"], importance: 2, socialImpact: { targets: [{ id: "greta", trust: -2 }, { id: "odile", trust: -2 }] } }),
    ]), "odile");
    expect(movedWatcher.axes.trust).toBe(-2);
    expect(movedWatcher.moments).toEqual([
      { entryId: "1", turnNumber: 1, text: "Rook broke his oath to the guildmaster while Odile watched", deltas: { trust: -2 } },
    ]);
  });

  it("hostile extraction semantics: weaponizing a secret is negative, never positive", () => {
    const report = deriveRelationship(sessionWith([
      entry({ id: "1", turnNumber: 1, text: "Mira rejected Rowan's request for secrecy, weaponizing his confession to demand payment in honest coin", importance: 3, socialImpact: { targets: [{ id: "mira", warmth: -1.5, trust: -1 }] } }),
    ]), "mira");
    expect(report.axes.warmth).toBeLessThan(0);
    expect(report.axes.trust).toBeLessThan(0);
  });
});

describe("relationshipStanceLine", () => {
  it("produces compact planner guidance", () => {
    const line = relationshipStanceLine(sessionWith([
      entry({ id: "small-shift", turnNumber: 1, text: "A small shift", socialImpact: { targets: [{ id: "greta", trust: 0.03 }] } }),
    ]), "greta", "Greta");
    expect(line).toContain("Greta");
    expect(line).toContain("trust neutral (0.03)");
  });
});

describe("meterPosition", () => {
  const tiers = tiersFor("trust");

  it.each([
    [0, 2.5 / 6],
    [2, 3 / 6],
    [4, 3.5 / 6],
    [10, 4.5 / 6],
    [14, 5 / 6],
    [40, 1],
    [-14, 0],
    [-20, 0],
  ])("maps score %s to tiered position %s", (score, expected) => {
    expect(meterPosition(score, tiers)).toBeCloseTo(expected);
  });

  it("uses the doubled Neutral floor on every axis", () => {
    for (const axis of ["trust", "warmth", "respectFear"] as const) {
      expect(tiersFor(axis).find(({ key }) => key === "neutral")?.min).toBe(-2);
    }
  });
});
