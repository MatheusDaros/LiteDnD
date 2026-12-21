import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyLedgerPatch, parseCampaignLedgerPatch } from "../../src/lib/ledger";
import type { CampaignLedger, CharacterFacts, InventoryHolder, InventoryItem, JournalEntry } from "../../src/lib/types";
import type { CharacterExpectation, InventoryExpectation, JournalExpectation, ReplayRecording } from "../../scripts/replays/replayTypes";

const replayDir = fileURLToPath(new URL(".", import.meta.url));
const replayFiles = readdirSync(replayDir).filter((file) => file.endsWith(".json")).sort();

function loadReplay(file: string): ReplayRecording {
  const recording = JSON.parse(readFileSync(join(replayDir, file), "utf8")) as ReplayRecording;
  expect(recording.version).toBe(1);
  expect(recording.turns.length).toBeGreaterThan(0);
  return recording;
}

function fold(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ");
}

function includesText(haystack: string, needle: string): boolean {
  return fold(haystack).includes(fold(needle));
}

function sameHolder(a: InventoryHolder, b: InventoryHolder): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "player" && b.type === "player") return true;
  if (a.type === "character" && b.type === "character") return a.characterId === b.characterId;
  if (a.type === "location" && b.type === "location") return a.locationId === b.locationId;
  return false;
}

function inventoryKey(item: InventoryItem, includeQuantity = true): string {
  return JSON.stringify([
    fold(item.name),
    includeQuantity ? item.quantity : null,
    fold(item.state ?? ""),
    item.holder,
  ]);
}

function updateInventoryIdMap(current: Map<string, string>, recordedInventory: InventoryItem[], replayInventory: InventoryItem[]): Map<string, string> {
  const next = new Map(current);
  const replayById = new Map(replayInventory.map((item) => [item.id, item]));
  const usedTargets = new Set(next.values());

  for (const recorded of recordedInventory) {
    if (!replayById.has(recorded.id)) continue;
    next.set(recorded.id, recorded.id);
    usedTargets.add(recorded.id);
  }

  for (const includeQuantity of [true, false]) {
    for (const recorded of recordedInventory) {
      if (next.has(recorded.id)) continue;
      const candidates = replayInventory.filter((item) => !usedTargets.has(item.id) && inventoryKey(item, includeQuantity) === inventoryKey(recorded, includeQuantity));
      if (candidates.length !== 1) continue;
      next.set(recorded.id, candidates[0].id);
      usedTargets.add(candidates[0].id);
    }
  }
  return next;
}

function remapInventoryItemIds(value: unknown, idMap: Map<string, string>): unknown {
  if (Array.isArray(value)) return value.map((entry) => remapInventoryItemIds(entry, idMap));
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
    key,
    key === "itemId" && typeof entry === "string" ? idMap.get(entry) ?? entry : remapInventoryItemIds(entry, idMap),
  ]));
}

function expectStateIntegrity(characterFacts: CharacterFacts[], ledger: CampaignLedger) {
  const characterIds = new Set(characterFacts.map((character) => character.id));
  expect(characterIds.size).toBe(characterFacts.length);
  const locationIds = new Set(ledger.locations.map((location) => location.id));
  expect(locationIds.size).toBe(ledger.locations.length);
  if (ledger.playerLocationId) expect(locationIds.has(ledger.playerLocationId)).toBe(true);

  const inventoryIds = new Set<string>();
  for (const item of ledger.inventory) {
    expect(inventoryIds.has(item.id)).toBe(false);
    inventoryIds.add(item.id);
    expect(item.quantity).toBeGreaterThan(0);
    if (item.holder.type === "character") expect(characterIds.has(item.holder.characterId)).toBe(true);
    if (item.holder.type === "location") expect(locationIds.has(item.holder.locationId)).toBe(true);
  }

  const journalIds = new Set<string>();
  for (const entry of ledger.journal) {
    expect(journalIds.has(entry.id)).toBe(false);
    journalIds.add(entry.id);
    for (const id of [...entry.actorIds, ...entry.witnessIds, ...entry.informedIds]) expect(characterIds.has(id)).toBe(true);
    if (entry.locationId) expect(locationIds.has(entry.locationId)).toBe(true);
  }
  for (const entry of ledger.journal) {
    for (const id of [...entry.aboutEntryIds, ...entry.supersedes, ...(entry.supersededBy ? [entry.supersededBy] : [])]) {
      expect(journalIds.has(id)).toBe(true);
    }
  }
}

function journalFailure(ledger: CampaignLedger): string {
  return ledger.journal.map((entry) => `[${entry.kind}] ${entry.id}: ${entry.text}`).join("\n");
}

function matchingJournal(ledger: CampaignLedger, expectation: JournalExpectation): JournalEntry | undefined {
  return ledger.journal.find((entry) =>
    (!expectation.kind || entry.kind === expectation.kind) &&
    (!expectation.provenance || entry.provenance === expectation.provenance) &&
    (!expectation.status || entry.status === expectation.status) &&
    expectation.textIncludes.every((text) => includesText(entry.text, text)));
}

function expectJournal(ledger: CampaignLedger, expectation: JournalExpectation) {
  const entry = matchingJournal(ledger, expectation);
  expect(entry, `missing journal expectation ${JSON.stringify(expectation)}\n${journalFailure(ledger)}`).toBeDefined();
  if (!entry) return;
  for (const id of expectation.witnessIds ?? []) expect(entry.witnessIds).toContain(id);
  for (const id of expectation.informedIds ?? []) expect(entry.informedIds).toContain(id);
  for (const id of expectation.absentAudienceIds ?? []) {
    expect(entry.witnessIds).not.toContain(id);
    expect(entry.informedIds).not.toContain(id);
  }
  for (const id of expectation.supersedes ?? []) expect(entry.supersedes).toContain(id);
}

function expectInventory(ledger: CampaignLedger, expectation: InventoryExpectation) {
  const matches = ledger.inventory.filter((item) => includesText(item.name, expectation.nameIncludes));
  if (expectation.absent) {
    expect(matches, `expected no inventory item matching ${expectation.nameIncludes}`).toEqual([]);
    return;
  }
  expect(matches.length, `missing inventory item matching ${expectation.nameIncludes}`).toBeGreaterThan(0);
  if (expectation.stackCount !== undefined) expect(matches).toHaveLength(expectation.stackCount);
  if (expectation.quantityTotal !== undefined) expect(matches.reduce((total, item) => total + item.quantity, 0)).toBe(expectation.quantityTotal);
  if (expectation.holder) expect(matches.some((item) => sameHolder(item.holder, expectation.holder!))).toBe(true);
  if (expectation.state !== undefined) expect(matches.some((item) => item.state && includesText(item.state, expectation.state!))).toBe(true);
}

function expectCharacter(characterFacts: CharacterFacts[], expectation: CharacterExpectation) {
  const character = characterFacts.find((candidate) => candidate.id === expectation.id);
  expect(character, `missing character ${expectation.id}`).toBeDefined();
  if (!character) return;
  if (expectation.locationId !== undefined) expect(character.locationId).toBe(expectation.locationId);
  if (expectation.presentInScene !== undefined) expect(character.presentInScene).toBe(expectation.presentInScene);
  for (const text of expectation.knownFactsInclude ?? []) {
    expect(character.knownFacts.some((fact) => includesText(fact, text)), `${character.id} did not know ${text}`).toBe(true);
  }
  for (const text of expectation.ignorantOfInclude ?? []) {
    expect(character.ignorantOf.some((fact) => includesText(fact, text)), `${character.id} was not ignorant of ${text}`).toBe(true);
  }
}

describe("recorded real-play ledger replays", () => {
  it("has committed replay fixtures", () => {
    expect(replayFiles.length).toBeGreaterThanOrEqual(2);
  });

  for (const file of replayFiles) {
    it(`replays ${file.replace(/\.json$/, "")} through extraction parsing and the ledger reducer`, () => {
      const recording = loadReplay(file);
      let state = structuredClone(recording.initialState);
      expectStateIntegrity(state.characterFacts, state.ledger);
      let inventoryIdMap = updateInventoryIdMap(new Map(), state.ledger.inventory, state.ledger.inventory);

      for (const turn of recording.turns) {
        const extraction = remapInventoryItemIds(turn.extraction, inventoryIdMap);
        const patch = parseCampaignLedgerPatch(extraction);
        const applied = applyLedgerPatch(state, patch, turn.turnNumber, turn.extractedAt);
        expect(applied.rejected, `turn ${turn.turnNumber} reducer rejections differ from the recording`).toEqual(turn.rejected);
        state = { characterFacts: applied.characterFacts, ledger: applied.ledger };
        inventoryIdMap = updateInventoryIdMap(inventoryIdMap, turn.inventoryAfter, state.ledger.inventory);
        expectStateIntegrity(state.characterFacts, state.ledger);
      }

      if (recording.expectations.playerLocationId) expect(state.ledger.playerLocationId).toBe(recording.expectations.playerLocationId);
      for (const expectation of recording.expectations.journal ?? []) expectJournal(state.ledger, expectation);
      for (const expectation of recording.expectations.inventory ?? []) expectInventory(state.ledger, expectation);
      for (const expectation of recording.expectations.characters ?? []) expectCharacter(state.characterFacts, expectation);
    });
  }
});
