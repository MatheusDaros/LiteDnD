import { describe, expect, it } from "vitest";
import { deriveRelationship, relationshipStanceLine, tierLabel, type RelationshipAxes } from "./relationships";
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

function sessionForImpacts(impacts: Array<{ turnNumber: number; deltas: Partial<RelationshipAxes> }>) {
  return sessionWith(impacts.map(({ turnNumber, deltas }, index) => entry({
    id: `impact-${index}`,
    turnNumber,
    text: `Impact ${index}`,
    socialImpact: { targets: [{ id: "greta", ...deltas }] },
  })));
}

function reportForImpacts(impacts: Array<{ turnNumber: number; deltas: Partial<RelationshipAxes> }>) {
  return deriveRelationship(sessionForImpacts(impacts), "greta");
}

describe("deriveRelationship", () => {
  it("starts neutral with no history", () => {
    const report = deriveRelationship(sessionWith([]), "greta");
    expect(report.axes).toEqual({ trust: 0, warmth: 0, respectFear: 0 });
    expect(report.tiers.trust).toEqual({ tier: 0, points: 0, key: "stranger", label: "Stranger" });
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

  it("gives tier 0 twenty-five points for a +1.0 impact", () => {
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: 1 } }]).tiers.trust)
      .toMatchObject({ tier: 0, points: 25 });
  });

  it("promotes at 100 points despite floating-point summation error", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 0.58 } },
      { turnNumber: 2, deltas: { trust: 1.14 } },
      { turnNumber: 3, deltas: { trust: 2.28 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 1, points: 0 });
  });

  it("does not demote when tier 1 losses land exactly on zero", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 0.01 } },
      { turnNumber: 3, deltas: { trust: 0.06 } },
      { turnNumber: 4, deltas: { trust: -0.035 } },
    ]);
    expect(report.tiers.trust.tier).toBe(1);
    expect(Math.abs(report.tiers.trust.points)).toBe(0);
  });

  it("promotes at exactly 100 points", () => {
    const report = reportForImpacts([{ turnNumber: 1, deltas: { trust: 4 } }]);
    expect(report.tiers.trust).toMatchObject({ tier: 1, points: 0, label: "Familiar" });
  });

  it("carries a tier 0 overflow of five points into tier 1 at two points", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 3.96 } },
      { turnNumber: 2, deltas: { trust: 0.2 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 1, points: 2 });
  });

  it("reprices a single tier 0 overflow of twenty-five points at tier 1", () => {
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: 5 } }]).tiers.trust)
      .toMatchObject({ tier: 1, points: 12.5 });
  });

  it("carries a huge tier 0 gain through to tier 5 and caps at 100", () => {
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: 1000 } }]).tiers.trust)
      .toMatchObject({ tier: 5, points: 100, label: "Unbreakable" });
  });

  it("gives a tier 1 +1.0 impact 12.5 points", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 1 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 1, points: 12.5 });
  });

  it("carries a tier 1 loss into the lower tier", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: -0.08 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 0, points: 98 });
  });

  it("carries an exact tenth of a point into the lower tier", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 0.008 } },
      { turnNumber: 3, deltas: { trust: -0.008 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 0, points: 99.9 });
  });

  it("cascades a large tier 2 loss through multiple tiers", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 8 } },
      { turnNumber: 3, deltas: { trust: 1.6 } },
      { turnNumber: 4, deltas: { trust: -6 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 0, points: 60 });
  });

  it("clamps a huge tier 1 loss at -100 in tier 0", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: -10 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 0, points: -100 });
  });

  it("clamps tier 0 losses at -100 points", () => {
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: -5 } }]).tiers.trust)
      .toMatchObject({ tier: 0, points: -100 });
  });

  it("scales small gains by the current tier without a cutoff", () => {
    const tier3 = reportForImpacts([
      ...Array.from({ length: 7 }, (_, index) => ({ turnNumber: index + 1, deltas: { trust: 4 } })),
      { turnNumber: 8, deltas: { trust: 0.05 } },
    ]).tiers.trust;
    expect(tier3.tier).toBe(3);
    expect(tier3.points).toBe(0.15625);

    const tier4 = reportForImpacts([
      ...Array.from({ length: 15 }, (_, index) => ({ turnNumber: index + 1, deltas: { trust: 4 } })),
      { turnNumber: 16, deltas: { trust: 0.2 } },
    ]).tiers.trust;
    expect(tier4.tier).toBe(4);
    expect(tier4.points).toBe(0.3125);
  });

  it("applies losses at the full rate on tier 2", () => {
    const report = reportForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 8 } },
      { turnNumber: 3, deltas: { trust: 4 } },
      { turnNumber: 5, deltas: { trust: -0.5 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 2, points: 12.5 });
  });

  it("caps tier 5 at 100 points without another promotion", () => {
    const report = reportForImpacts([
      ...Array.from({ length: 31 }, (_, index) => ({ turnNumber: index + 1, deltas: { trust: 4 } })),
      { turnNumber: 32, deltas: { trust: 1000 } },
    ]);
    expect(report.tiers.trust).toMatchObject({ tier: 5, points: 100, label: "Unbreakable" });
  });

  it("uses tier 0 tags at -60, -10, and +10 points", () => {
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: -2.4 } }]).tiers.trust)
      .toMatchObject({ tier: 0, points: -60, key: "hostile", label: "Hostile" });
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: -0.4 } }]).tiers.trust)
      .toMatchObject({ tier: 0, points: -10, key: "wary", label: "Wary" });
    expect(reportForImpacts([{ turnNumber: 1, deltas: { trust: 0.4 } }]).tiers.trust)
      .toMatchObject({ tier: 0, points: 10, key: "stranger", label: "Stranger" });
  });

  it("folds by turn number and journal order", () => {
    const byTurn = reportForImpacts([
      { turnNumber: 7, deltas: { trust: 0.05 } },
      ...[6, 5, 4, 3, 2, 1].map((turnNumber) => ({ turnNumber, deltas: { trust: 4 } })),
    ]).tiers.trust;
    expect(byTurn).toMatchObject({ tier: 2, points: 75.3125 });

    const sameTurn = reportForImpacts([
      ...Array.from({ length: 6 }, (_, index) => ({ turnNumber: index + 1, deltas: { trust: 4 } })),
      { turnNumber: 7, deltas: { trust: 4 } },
      { turnNumber: 7, deltas: { trust: 0.1 } },
    ]).tiers.trust;
    expect(sameTurn).toMatchObject({ tier: 3, points: 0.3125 });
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
  it("uses the exact tier-and-points stance line", () => {
    const session = sessionForImpacts([
      { turnNumber: 1, deltas: { trust: 4 } },
      { turnNumber: 2, deltas: { trust: 3.36, warmth: -1.2 } },
    ]);
    const report = deriveRelationship(session, "greta");
    expect(report.axes.trust).toBeCloseTo(7.36);
    expect(relationshipStanceLine(session, "greta", "Greta"))
      .toBe("Greta's stance toward the player: trust tier 1 Familiar (42/100), warmth tier 0 Cold (-30/100), respect tier 0 Neutral (0/100)");
  });
});

describe("tierLabel", () => {
  it.each([
    ["trust", 0, -60, "Hostile"],
    ["trust", 0, -10, "Wary"],
    ["trust", 0, 10, "Stranger"],
    ["warmth", 1, 0, "Friendly"],
    ["warmth", 0, -30, "Cold"],
    ["warmth", 0, -50, "Hateful"],
    ["respectFear", 99, 0, "Awed"],
  ] as const)("returns the label for %s tier %s at %s points", (axis, tier, points, expected) => {
    expect(tierLabel(axis, tier, points)).toBe(expected);
  });
});
