import { describe, expect, it } from "vitest";
import { buildLedgerPatchSchema, NEW_ENTITY_ID_PATTERN } from "./geminiClient";
import type { GameSession } from "./types";

const session = {
  characterFacts: [{ id: "rook" }, { id: "guard-bram" }],
  ledger: { locations: [{ id: "loc-cellar" }] },
} as unknown as GameSession;

describe("buildLedgerPatchSchema", () => {
  it("constrains character references to established ids plus the invention escape hatch", () => {
    const schema = buildLedgerPatchSchema(session) as never as {
      properties: { journal: { items: { anyOf: { properties: { actorIds: { items: { anyOf: { enum?: string[]; pattern?: string }[] } } } }[] } } };
    };
    const branches = schema.properties.journal.items.anyOf[0].properties.actorIds.items.anyOf;
    expect(branches[0].enum).toEqual(["rook", "guard-bram"]);
    expect(branches[1].pattern).toBe(NEW_ENTITY_ID_PATTERN);
  });

  it("constrains location references the same way", () => {
    const schema = buildLedgerPatchSchema(session) as never as {
      properties: { playerLocationId: { anyOf: { enum?: string[] }[] } };
    };
    expect(schema.properties.playerLocationId.anyOf[0].enum).toEqual(["loc-cellar"]);
  });

  it("falls back to the invention pattern alone when nothing is established yet", () => {
    const empty = { characterFacts: [], ledger: { locations: [] } } as unknown as GameSession;
    const schema = buildLedgerPatchSchema(empty) as never as {
      properties: { playerLocationId: { pattern?: string } };
    };
    expect(schema.properties.playerLocationId.pattern).toBe(NEW_ENTITY_ID_PATTERN);
  });

  it("ties a memory's place to its location resolution", () => {
    const schema = buildLedgerPatchSchema(session) as never as {
      properties: { journal: { items: { anyOf: { required: string[]; properties: { locationId?: unknown; locationResolution: { enum: string[] } } }[] } } };
    };
    const [placed, unplaced] = schema.properties.journal.items.anyOf;
    expect(placed.properties.locationResolution.enum).toEqual(["exact"]);
    expect(placed.required).toContain("locationId");
    expect(unplaced.properties.locationResolution.enum).toEqual(["final-scene", "unknown"]);
    expect(unplaced.properties.locationId).toBeUndefined();
  });
});
