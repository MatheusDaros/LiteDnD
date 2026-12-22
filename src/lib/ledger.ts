import {
  type CampaignLedger,
  type CharacterFacts,
  type InventoryHolder,
  type InventoryItem,
  type JournalKind,
  type LedgerProvenance,
} from "./types";

export type PresencePatch = "present" | "absent" | "unknown";
export type PlayerSceneOverlap = "throughout" | "partial" | "none" | "unknown";
export type JournalLocationResolution = "exact" | "final-scene" | "unknown";

export interface KnowledgePatch {
  text: string;
  sourceEntryId?: string;
}

export interface SceneOverlapPatch {
  locationId: string;
  overlap: PlayerSceneOverlap;
}

export interface CharacterLedgerPatch {
  id: string;
  name?: string;
  role?: string;
  addKnownFacts?: KnowledgePatch[];
  removeKnownFacts?: string[];
  addIgnorantOf?: string[];
  removeIgnorantOf?: KnowledgePatch[];
  visualAnchor?: string;
  clearVisualAnchor?: boolean;
  locationId?: string;
  clearLocation?: boolean;
  /** Ordered locations occupied or passed through during this turn when movement is relevant to validating memories. */
  pathLocationIds?: string[];
  /** Turn-local proximity/opportunity overlap with any player-centered scene; use partial for brief participation and none only when overlap was impossible. */
  playerSceneOverlap?: PlayerSceneOverlap;
  /** Location-specific player-scene overlap during travel; these entries override the coarser turn-wide value for that location. */
  sceneOverlaps?: SceneOverlapPatch[];
  /** Turn-local proximity/opportunity overlap specifically with the scene where the turn ends. */
  finalSceneOverlap?: PlayerSceneOverlap;
  presence?: PresencePatch;
  /** Durable agenda evolution: partial updates merge into the character's existing agenda; progress moves forward, never sideways. */
  agenda?: { want?: string; scheme?: string; leverage?: string; progress?: string };
}

export interface LocationLedgerPatch {
  id: string;
  label: string;
}

export interface InventoryOperation {
  op: "add" | "move" | "update" | "remove";
  itemId?: string;
  id?: string;
  name?: string;
  quantity?: number;
  holder?: InventoryHolder;
  to?: InventoryHolder;
  state?: string;
  clearState?: boolean;
}

export interface JournalEntryPatch {
  id: string;
  kind: JournalKind;
  text: string;
  provenance: LedgerProvenance;
  actorIds?: string[];
  witnessIds?: string[];
  informedIds?: string[];
  locationId?: string;
  /** Declares whether locationId is exact, the event belongs to the final scene, or its location is genuinely unknown. */
  locationResolution?: JournalLocationResolution;
  importance: number;
  tags?: string[];
  aboutEntryIds?: string[];
  supersedes?: string[];
  socialImpact?: { targets?: Array<{ id?: string; trust?: number; warmth?: number; respectFear?: number }> };
}

export interface CampaignLedgerPatch {
  characters?: CharacterLedgerPatch[];
  locations?: LocationLedgerPatch[];
  playerLocationId?: string;
  clearPlayerLocation?: boolean;
  inventory?: InventoryOperation[];
  journal?: JournalEntryPatch[];
  retractJournalIds?: string[];
}

export interface LedgerRejection {
  section: "characters" | "locations" | "playerLocation" | "inventory" | "journal";
  index: number;
  reason: string;
}

export interface ApplyLedgerPatchResult {
  characterFacts: CharacterFacts[];
  ledger: CampaignLedger;
  rejected: LedgerRejection[];
  changed: boolean;
}

const journalKinds = new Set<JournalKind>(["event", "dialogue", "joke", "promise", "secret", "inventory", "location", "relationship", "lore"]);
const provenances = new Set<LedgerProvenance>(["observed", "testimony", "rumor", "world"]);
const locationResolutions = new Set<JournalLocationResolution>(["exact", "final-scene", "unknown"]);

function clean(value: string | undefined): string {
  return value?.trim().replace(/\s+/g, " ") ?? "";
}

function normalized(value: string | undefined): string {
  return clean(value).toLowerCase();
}

function uniqueStrings(values: readonly string[] | undefined): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const value of values ?? []) {
    const text = clean(value);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function removeStrings(existing: readonly string[], removals: readonly string[] | undefined): string[] {
  const remove = new Set((removals ?? []).map((value) => normalized(value)).filter(Boolean));
  return remove.size ? existing.filter((value) => !remove.has(normalized(value))) : [...existing];
}

function newId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2);
  return `${prefix}_${random}`;
}

function sameHolder(a: InventoryHolder, b: InventoryHolder): boolean {
  if (a.type !== b.type) return false;
  if (a.type === "player" && b.type === "player") return true;
  if (a.type === "character" && b.type === "character") return a.characterId === b.characterId;
  if (a.type === "location" && b.type === "location") return a.locationId === b.locationId;
  return false;
}

function validQuantity(quantity: number | undefined): quantity is number {
  return quantity === undefined || (Number.isSafeInteger(quantity) && quantity > 0);
}

function holderValid(holder: InventoryHolder, characterIds: Set<string>, locationIds: Set<string>): boolean {
  if (holder.type === "player") return true;
  if (holder.type === "character") return characterIds.has(holder.characterId);
  return locationIds.has(holder.locationId);
}

const CURRENCY_WORDS = /^(?:(?:bag|pouch|handful|pile|stack|small|large|few|some|of|and|the|a|an|\d+)\s+)*(?:(?:gold|silver|copper|platinum|electrum|bronze)\s+)?(?:coins?|pieces?|shillings?|crowns?|marks?|penn(?:y|ies)|guilders?|ducats?|bits?|gold|silver|copper|platinum|electrum|bronze)$/i;

// strong state words are never provenance — prefix match even in multi-word notes ("Counterfeit Replicas");
// weak form words are ambiguous ("ore" the form vs "ore sale" the provenance) — those require exact match
const COIN_STATE_WEAK = /^\((?:scrap|foreign|dust|nugget|nuggets|bar|bars|ingot|ingots|ore|flake|flakes)\)$/i;
/** Money is fungible: provenance belongs in the journal, not in the item name —
 *  "Silver Coins (Loan)" and "Silver Coins" are one stack. Provenance vocabulary is
 *  open-ended, so parentheticals on wholly-denomination names strip by default and only
 *  a closed set of physical-state qualifiers survives: "Silver Coins (Cursed)" is not
 *  the same money, "Bronze (Scrap)" is not spendable coin, "Gold Ring" is jewelry. */
function canonicalizeCurrency(name: string, state: string | undefined): { name: string; state: string | undefined } {
  const trimmed = name.trim();
  const match = trimmed.match(/^(.*?)(\s*\([^)]*\)\s*)+$/);
  const base = match ? match[1].replace(/\s{2,}/g, " ").trim() : trimmed;
  // state canonicalizes as a sorted condition set for currency only — arbitrary item
  // states are freeform descriptions where commas and word order carry meaning
  if (!base || !CURRENCY_WORDS.test(base)) return { name: trimmed, state };
  // for currency, canonical state is only the recognized condition vocabulary found in the
  // text — extraction often writes provenance or description prose into state, and fungible
  // money must never fragment over flavor. what isn't a physical condition isn't state.
  const stateParts = new Set(state ? [...state.toLowerCase().matchAll(/\b(cursed|counterfeit|counterfeited|fake|clipped|bent|melted|enchanted|blessed|poisoned|defaced|marked|scratched|worn|tarnished|corroded|rusted|plated|stamped|pierced|holed|notched|split|chipped|bloodied|grimy)\b/g)].map((found) => found[1]) : []);
  const finish = (canonicalName: string) => {
    const sorted = [...stateParts].sort();
    return { name: canonicalName, state: sorted.length ? sorted.join(", ") : undefined };
  };
  if (!match) return finish(trimmed);
  const notes = trimmed.slice(match[1].length).match(/\([^)]*\)/g) ?? [];
  if (!notes.length) return finish(trimmed);
  // strong qualifiers strip into state even when weak form words are present, so a stored
  // name never carries a condition — otherwise clearing the state could not lift it.
  // multi-condition notes split on commas: "(Cursed, Counterfeit)" carries both.
  const weakNotes = notes.filter((note) => COIN_STATE_WEAK.test(note));
  for (const note of notes) {
    if (COIN_STATE_WEAK.test(note)) continue;
    for (const part of note.slice(1, -1).split(",")) {
      const word = part.trim().toLowerCase().match(/^(cursed|counterfeit|counterfeited|fake|clipped|bent|melted|enchanted|blessed|poisoned|defaced|marked|scratched|worn|tarnished|corroded|rusted|plated|stamped|pierced|holed|notched|split|chipped|bloodied|grimy)\b/);
      if (word) stateParts.add(word[1]);
    }
  }
  const canonicalName = weakNotes.length ? `${base} ${weakNotes.join(" ")}` : base;
  return finish(canonicalName);
}

function sameStack(item: InventoryItem, name: string, state: string | undefined, holder: InventoryHolder): boolean {
  const op = canonicalizeCurrency(name, state);
  const stored = canonicalizeCurrency(item.name, item.state);
  return normalized(stored.name) === normalized(op.name) && normalized(stored.state) === normalized(op.state) && sameHolder(item.holder, holder);
}


function cloneState(characterFacts: CharacterFacts[], ledger: CampaignLedger): { characterFacts: CharacterFacts[]; ledger: CampaignLedger } {
  return structuredClone({ characterFacts, ledger });
}

function rejectionsPush(rejected: LedgerRejection[], section: LedgerRejection["section"], index: number, reason: string) {
  rejected.push({ section, index, reason });
}

function mergeFacts(existing: readonly string[], additions: readonly string[] | undefined): string[] {
  const merged = [...existing];
  const seen = new Set(existing.map((value) => normalized(value)));
  for (const fact of uniqueStrings(additions)) {
    const key = normalized(fact);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(fact);
  }
  return merged;
}

function establishedLocation(character: CharacterFacts | undefined, playerLocationId: string | undefined): string | undefined {
  return character?.locationId ?? (character?.isPlayer ? playerLocationId : undefined);
}

function overlapWithPlayerScene(
  initial: CharacterFacts | undefined,
  final: CharacterFacts | undefined,
  explicit: PlayerSceneOverlap | undefined,
  pathLocationIds: readonly string[],
  sceneLocationId: string | undefined,
): PlayerSceneOverlap {
  if (explicit && explicit !== "unknown") return explicit;
  if (initial?.presentInScene === true || final?.presentInScene === true) return "partial";
  if (sceneLocationId && pathLocationIds.includes(sceneLocationId)) return "partial";
  return "unknown";
}

function overlapAtLocation(sceneOverlaps: readonly SceneOverlapPatch[], locationId: string | undefined): PlayerSceneOverlap | undefined {
  if (!locationId) return undefined;
  return sceneOverlaps.find((sceneOverlap) => sceneOverlap.locationId === locationId)?.overlap;
}

function witnessConflicts(
  initial: CharacterFacts | undefined,
  final: CharacterFacts | undefined,
  locationId: string | undefined,
  locationResolution: JournalLocationResolution,
  initialPlayerLocationId: string | undefined,
  finalPlayerLocationId: string | undefined,
  pathLocationIds: readonly string[] = [],
  directPerception = true,
  playerSceneOverlap: PlayerSceneOverlap | undefined = undefined,
  finalSceneOverlap: PlayerSceneOverlap | undefined = undefined,
  locationSceneOverlaps: readonly SceneOverlapPatch[] = [],
  eventIncludesPlayer = false,
  playerSceneStable = false,
): boolean {
  const playerParticipant = Boolean(initial?.isPlayer || final?.isPlayer);
  if (locationResolution === "unknown") {
    return directPerception ? !playerParticipant : false;
  }

  const initialEstablished = establishedLocation(initial, initialPlayerLocationId);
  const finalEstablished = establishedLocation(final, finalPlayerLocationId);
  const explicitPath = uniqueStrings(pathLocationIds);
  if (locationResolution === "final-scene") {
    if (playerParticipant) return false;
    const locationFinalOverlap = overlapAtLocation(locationSceneOverlaps, finalPlayerLocationId);
    const effectiveFinalOverlap = finalSceneOverlap ?? (locationFinalOverlap === "none" ? "none" : undefined);
    const positiveFinalOverlap = effectiveFinalOverlap === "partial" || effectiveFinalOverlap === "throughout" ||
      (!effectiveFinalOverlap && playerSceneStable && (playerSceneOverlap === "partial" || playerSceneOverlap === "throughout"));
    if (positiveFinalOverlap) return false;
    if (directPerception) {
      if (effectiveFinalOverlap === "none") return true;
      const overlap = overlapWithPlayerScene(initial, final, playerSceneOverlap, explicitPath, finalPlayerLocationId);
      if (overlap === "none") return true;
    }
    if (!directPerception) {
      if (final?.presentInScene === true) return false;
      if (finalPlayerLocationId && finalEstablished === finalPlayerLocationId) return false;
      if (playerSceneStable && finalPlayerLocationId) {
        const physicalEvidence = new Set([initialEstablished, finalEstablished, ...explicitPath].filter((value): value is string => Boolean(value)));
        if (physicalEvidence.has(finalPlayerLocationId)) return false;
      }
      return true;
    }
    if (final?.presentInScene === true) return false;
    if (finalPlayerLocationId && finalEstablished === finalPlayerLocationId) return false;
    return true;
  }

  const eventLocationId = locationId;
  if (!eventLocationId) return true;
  const locationOverlap = overlapAtLocation(locationSceneOverlaps, eventLocationId);
  const possibleLocations = new Set([initialEstablished, finalEstablished, ...explicitPath].filter((value): value is string => Boolean(value)));
  if (!playerParticipant && eventIncludesPlayer) {
    if (locationOverlap === "partial" || locationOverlap === "throughout") return false;
    if (locationOverlap !== "none" && playerSceneOverlap === "throughout") return false;
    const overlap = overlapWithPlayerScene(initial, final, playerSceneOverlap, explicitPath, eventLocationId);
    if (locationOverlap !== "none" && playerSceneStable && (overlap === "partial" || overlap === "throughout")) return false;
    if (directPerception) {
      if (locationOverlap === "none") return true;
      if (overlap === "none") return true;
    }
    if (possibleLocations.has(eventLocationId)) return false;
    return true;
  }
  return possibleLocations.size > 0 && !possibleLocations.has(eventLocationId);
}

export function applyLedgerPatch(
  state: { characterFacts: CharacterFacts[]; ledger: CampaignLedger },
  patch: CampaignLedgerPatch,
  turnNumber: number,
  createdAt = new Date().toISOString(),
): ApplyLedgerPatchResult {
  const before = JSON.stringify(state);
  const initialCharacterFacts = structuredClone(state.characterFacts);
  const initialPlayerLocationId = state.ledger.playerLocationId;
  const { characterFacts, ledger } = cloneState(state.characterFacts, state.ledger);
  const rejected: LedgerRejection[] = [];
  const pendingKnowledge: Array<{
    target: CharacterFacts;
    index: number;
    playerSceneOverlap?: PlayerSceneOverlap;
    additions: KnowledgePatch[];
    ignoranceRemovals: KnowledgePatch[];
  }> = [];

  for (const [index, locationPatch] of (patch.locations ?? []).entries()) {
    const id = clean(locationPatch.id);
    const label = clean(locationPatch.label);
    if (!id || !label) {
      rejectionsPush(rejected, "locations", index, "Location id and label are required.");
      continue;
    }
    const existing = ledger.locations.find((location) => location.id === id);
    if (existing) {
      if (existing.label !== label) {
        existing.label = label;
        existing.updatedTurn = turnNumber;
      }
    } else if (ledger.locations.some((location) => normalized(location.label) === normalized(label))) {
      rejectionsPush(rejected, "locations", index, "A location with that label already exists.");
    } else {
      ledger.locations.push({ id, label, firstTurn: turnNumber, updatedTurn: turnNumber });
    }
  }

  const locationIds = () => new Set(ledger.locations.map(({ id }) => id));
  let playerLocationChanged = false;
  if (patch.clearPlayerLocation && patch.playerLocationId) {
    rejectionsPush(rejected, "playerLocation", 0, "Player location cannot be set and cleared in the same patch.");
  } else if (patch.clearPlayerLocation) {
    playerLocationChanged = ledger.playerLocationId !== undefined;
    delete ledger.playerLocationId;
  } else if (patch.playerLocationId) {
    const id = clean(patch.playerLocationId);
    if (!locationIds().has(id)) rejectionsPush(rejected, "playerLocation", 0, "Player location does not exist.");
    else {
      playerLocationChanged = ledger.playerLocationId !== id;
      ledger.playerLocationId = id;
    }
  }
  if (playerLocationChanged) {
    for (const character of characterFacts) delete character.presentInScene;
    const player = characterFacts.find(({ isPlayer }) => isPlayer);
    if (player && ledger.playerLocationId) player.presentInScene = true;
  }

  const contradictoryOverlapCharacterIds = new Set<string>();
  const pathLocationsById = new Map<string, string[]>();
  const sceneOverlapsById = new Map<string, PlayerSceneOverlap>();
  const finalSceneOverlapsById = new Map<string, PlayerSceneOverlap>();
  const locationSceneOverlapsById = new Map<string, SceneOverlapPatch[]>();
  for (const [index, characterPatch] of (patch.characters ?? []).entries()) {
    const id = clean(characterPatch.id);
    if (!id) {
      rejectionsPush(rejected, "characters", index, "Character id is required.");
      continue;
    }
    const existing = characterFacts.find((character) => character.id === id);
    if (!existing && !clean(characterPatch.name)) {
      rejectionsPush(rejected, "characters", index, "New characters require a name.");
      continue;
    }
    if (characterPatch.locationId && characterPatch.clearLocation) {
      rejectionsPush(rejected, "characters", index, "Character location cannot be set and cleared together.");
      continue;
    }
    if (characterPatch.locationId !== undefined && !clean(characterPatch.locationId)) {
      rejectionsPush(rejected, "characters", index, "Character location cannot be blank; clear it explicitly instead.");
      continue;
    }
    if (characterPatch.locationId && !locationIds().has(characterPatch.locationId)) {
      rejectionsPush(rejected, "characters", index, "Character location does not exist.");
      continue;
    }
    const pathLocationIds = uniqueStrings(characterPatch.pathLocationIds);
    if (pathLocationIds.some((pathLocationId) => !locationIds().has(pathLocationId))) {
      rejectionsPush(rejected, "characters", index, "Character travel path references a location that does not exist.");
      continue;
    }
    if (characterPatch.playerSceneOverlap !== undefined && !["throughout", "partial", "none", "unknown"].includes(characterPatch.playerSceneOverlap)) {
      rejectionsPush(rejected, "characters", index, "Character player-scene overlap is invalid.");
      continue;
    }
    if (characterPatch.finalSceneOverlap !== undefined && !["throughout", "partial", "none", "unknown"].includes(characterPatch.finalSceneOverlap)) {
      rejectionsPush(rejected, "characters", index, "Character final-scene overlap is invalid.");
      continue;
    }
    const sceneOverlapPatches: SceneOverlapPatch[] = [];
    const sceneOverlapValues = new Map<string, PlayerSceneOverlap>();
    let invalidSceneOverlap = false;
    for (const sceneOverlap of characterPatch.sceneOverlaps ?? []) {
      const sceneLocationId = clean(sceneOverlap.locationId);
      if (!sceneLocationId || !locationIds().has(sceneLocationId) || !["throughout", "partial", "none", "unknown"].includes(sceneOverlap.overlap)) {
        rejectionsPush(rejected, "characters", index, "Character scene overlap references a missing location or invalid overlap.");
        invalidSceneOverlap = true;
        break;
      }
      const existingOverlap = sceneOverlapValues.get(sceneLocationId);
      if (existingOverlap && existingOverlap !== sceneOverlap.overlap) {
        rejectionsPush(rejected, "characters", index, "Character scene overlap is contradictory for the same location.");
        invalidSceneOverlap = true;
        break;
      }
      sceneOverlapValues.set(sceneLocationId, sceneOverlap.overlap);
      if (sceneOverlap.overlap !== "unknown") sceneOverlapPatches.push({ locationId: sceneLocationId, overlap: sceneOverlap.overlap });
    }
    if (invalidSceneOverlap) continue;
    const positiveOverlap = (overlap: PlayerSceneOverlap | undefined) => overlap === "partial" || overlap === "throughout";
    const declaredSceneOverlaps = [...sceneOverlapValues.values()].filter((overlap) => overlap !== "unknown");
    const finalLocationOverlap = ledger.playerLocationId ? sceneOverlapValues.get(ledger.playerLocationId) : undefined;
    const contradictoryOverlap = Boolean(
      (characterPatch.playerSceneOverlap === "throughout" && (
        characterPatch.finalSceneOverlap === "partial" || characterPatch.finalSceneOverlap === "none" ||
        declaredSceneOverlaps.some((overlap) => overlap !== "throughout")
      )) ||
      (characterPatch.playerSceneOverlap === "none" && (
        positiveOverlap(characterPatch.finalSceneOverlap) || declaredSceneOverlaps.some((overlap) => positiveOverlap(overlap))
      )) ||
      (positiveOverlap(characterPatch.finalSceneOverlap) && finalLocationOverlap === "none") ||
      (characterPatch.presence === "present" && (
        characterPatch.playerSceneOverlap === "none" || characterPatch.finalSceneOverlap === "none" || finalLocationOverlap === "none"
      )) ||
      (characterPatch.presence === "absent" && (
        characterPatch.playerSceneOverlap === "throughout" || characterPatch.finalSceneOverlap === "throughout" || finalLocationOverlap === "throughout"
      ))
    );
    if (contradictoryOverlap) {
      contradictoryOverlapCharacterIds.add(id);
      rejectionsPush(rejected, "characters", index, "Contradictory overlap or endpoint presence state.");
      continue;
    }
    if (characterPatch.visualAnchor !== undefined && characterPatch.clearVisualAnchor) {
      rejectionsPush(rejected, "characters", index, "Visual anchor cannot be set and cleared together.");
      continue;
    }
    const redundantPlayerLocation = Boolean(existing?.isPlayer) && characterPatch.locationId !== undefined && !characterPatch.clearLocation && clean(characterPatch.locationId) === ledger.playerLocationId;
    if (existing?.isPlayer && (characterPatch.clearLocation || (characterPatch.locationId !== undefined && !redundantPlayerLocation))) {
      rejectionsPush(rejected, "characters", index, "Use playerLocationId for player movement; character location patches cannot move the player.");
      continue;
    }
    if (existing?.isPlayer && characterPatch.presence === "absent") {
      rejectionsPush(rejected, "characters", index, "The player character cannot be absent from their own scene.");
      continue;
    }
    if (pathLocationIds.length) {
      pathLocationsById.set(id, uniqueStrings([...pathLocationsById.get(id) ?? [], ...pathLocationIds]));
    }
    if (characterPatch.playerSceneOverlap && characterPatch.playerSceneOverlap !== "unknown") {
      sceneOverlapsById.set(id, characterPatch.playerSceneOverlap);
    }
    if (characterPatch.finalSceneOverlap && characterPatch.finalSceneOverlap !== "unknown") {
      finalSceneOverlapsById.set(id, characterPatch.finalSceneOverlap);
    }
    if (sceneOverlapPatches.length) locationSceneOverlapsById.set(id, sceneOverlapPatches);

    const target = existing ?? {
      id,
      name: clean(characterPatch.name),
      knownFacts: [],
      ignorantOf: [],
    };
    if (!existing) characterFacts.push(target);
    if (!target.isPlayer && clean(characterPatch.name)) target.name = clean(characterPatch.name);
    if (characterPatch.role !== undefined) {
      const role = clean(characterPatch.role);
      if (role) target.role = role;
    }
    target.knownFacts = removeStrings(target.knownFacts, characterPatch.removeKnownFacts);
    target.ignorantOf = mergeFacts(target.ignorantOf, characterPatch.addIgnorantOf);
    pendingKnowledge.push({
      target,
      index,
      playerSceneOverlap: characterPatch.playerSceneOverlap,
      additions: characterPatch.addKnownFacts ?? [],
      ignoranceRemovals: characterPatch.removeIgnorantOf ?? [],
    });
    if (characterPatch.clearVisualAnchor) delete target.visualAnchor;
    else if (characterPatch.visualAnchor !== undefined && clean(characterPatch.visualAnchor)) target.visualAnchor = clean(characterPatch.visualAnchor);
    if (characterPatch.agenda && !target.isPlayer) {
      const current = target.agenda ?? { want: "", scheme: "", leverage: "", progress: "" };
      const merged = {
        want: clean(characterPatch.agenda.want) || current.want,
        scheme: clean(characterPatch.agenda.scheme) || current.scheme,
        leverage: clean(characterPatch.agenda.leverage) || current.leverage,
        progress: clean(characterPatch.agenda.progress) || current.progress,
      };
      if (merged.want) target.agenda = merged;
    }
    const characterLocationChanged = redundantPlayerLocation ? false : characterPatch.clearLocation ? target.locationId !== undefined :
      characterPatch.locationId !== undefined && target.locationId !== clean(characterPatch.locationId);
    if (characterPatch.clearLocation) delete target.locationId;
    else if (characterPatch.locationId) target.locationId = clean(characterPatch.locationId);
    if (characterLocationChanged && characterPatch.presence === undefined) delete target.presentInScene;
    if (characterPatch.presence === "present") target.presentInScene = true;
    else if (characterPatch.presence === "absent") target.presentInScene = false;
    else if (characterPatch.presence === "unknown") delete target.presentInScene;
  }

  const canonicalPlayer = characterFacts.find(({ isPlayer }) => isPlayer);
  if (canonicalPlayer) {
    if (ledger.playerLocationId) canonicalPlayer.locationId = ledger.playerLocationId;
    else delete canonicalPlayer.locationId;
  }

  const characterIds = () => new Set(characterFacts.map(({ id }) => id));
  const playerId = canonicalPlayer?.id;
  // models sometimes write the character's name where the id belongs ("rowan" for "Rowan");
  // a unique case-insensitive name match is a high-precision repair, not a guess
  // exact-name aliases (slug/bare of the full name) live in a stronger tier than first-name
  // aliases: "Bram" the character must resolve even when a "Bram Cole" also exists, while a
  // bare first name shared by two different characters stays unusable in both tiers
  const claimAlias = (map: Map<string, string>, ambiguous: Set<string>, key: string, characterId: string) => {
    if (!key || ambiguous.has(key)) return;
    if (map.has(key) && map.get(key) !== characterId) {
      // once ambiguous, always ambiguous — a third same-named character must not re-claim the alias
      map.delete(key);
      ambiguous.add(key);
    } else if (!map.has(key)) {
      map.set(key, characterId);
    }
  };
  const characterIdByNameSlug = new Map<string, string>();
  const ambiguousSlugs = new Set<string>();
  const characterIdByFirstName = new Map<string, string>();
  const ambiguousFirstNames = new Set<string>();
  for (const character of characterFacts) {
    const slug = normalized(character.name).replace(/\s+/g, "-");
    const bare = normalized(character.name).replace(/\s+/g, "");
    // models often write a first name where an id belongs — alias it in the weaker tier
    const firstName = normalized(character.name).split(/\s+/)[0] ?? "";
    // the space-stripped bare form lives in the weak tier with first names: a bare
    // concatenation colliding with another character's first name is genuinely ambiguous
    // ("joann" for Jo Ann vs Joann Smith) and must be rejected, never silently misrouted
    for (const key of [slug]) claimAlias(characterIdByNameSlug, ambiguousSlugs, key, character.id);
    for (const key of [bare, firstName]) claimAlias(characterIdByFirstName, ambiguousFirstNames, key, character.id);
  }
  // one resolver for every character-reference field: exact ids pass through; padded or
  // whitespace-mangled ids trim clean; unique slug/bare/first-name aliases repair
  // deterministically. ambiguous aliases never repair — misrouted memory is worse than
  // a rejection
  const repairCharacterReference = (reference: string): string => {
    const trimmed = reference.trim();
    if (characterFacts.some(({ id }) => id === trimmed)) return trimmed;
    const key = normalized(trimmed);
    // collect what each tier claims; tiers that disagree with each other mean the
    // reference is genuinely ambiguous — a bare token matching one character's first
    // name and another's concatenated full name ("joann" for Joann Smith vs Jo Ann Lee)
    // must never silently misroute a memory. no repair beats a wrong repair
    // no collapsed-form lookups: "jo ann" collapsed to "joann" is unresolvable — it is as
    // much Jo Ann Lee's concatenation as Joann Smith's first name. rejection is correct
    // there; only forms with a single coherent reading may repair
    const candidates = new Set([
      characterIdByNameSlug.get(key.replace(/\s+/g, "-")),
      characterIdByFirstName.get(key),
    ].filter((id): id is string => Boolean(id)));
    return candidates.size === 1 ? [...candidates][0] : trimmed;
  };
  const normalizeHolder = (holder: InventoryHolder): InventoryHolder => {
    if (holder.type !== "character") return holder;
    const repairedId = repairCharacterReference(holder.characterId ?? "");
    if (repairedId === playerId) return { type: "player" };
    if (repairedId !== holder.characterId) return { type: "character", characterId: repairedId };
    return holder;
  };
  const itemById = (id: string | undefined) => ledger.inventory.find((item) => item.id === clean(id));

  // update ops that make a stack identical to another queue here and fold after the patch
  const pendingFolds: string[] = [];

  for (const [index, operation] of (patch.inventory ?? []).entries()) {
    const reject = (reason: string) => rejectionsPush(rejected, "inventory", index, reason);
    if (!validQuantity(operation.quantity)) {
      reject("Inventory quantity must be a positive integer.");
      continue;
    }
    const rawTargetHolder = operation.op === "add" ? operation.holder : operation.to;
    const targetHolder = rawTargetHolder ? normalizeHolder(rawTargetHolder) : undefined;
    if ((operation.op === "add" || operation.op === "move") && (!targetHolder || !holderValid(targetHolder, characterIds(), locationIds()))) {
      reject("Inventory holder does not exist.");
      continue;
    }

    if (operation.op === "add") {
      const name = clean(operation.name);
      if (!name || !operation.holder) {
        reject("Added inventory requires a name and holder.");
        continue;
      }
      const id = clean(operation.id);
      const quantity = operation.quantity ?? 1;
      const state = clean(operation.state) || undefined;
      const holder = normalizeHolder(operation.holder);
      const canonical = canonicalizeCurrency(name, state);
      const existingStack = ledger.inventory.find((item) => sameStack(item, canonical.name, canonical.state, holder));
      // merge before the id-collision check: models repeat natural ids like "copper-coins"
      // across turns, and a colliding add of the same canonical stack is a merge, not a
      // conflict — rejecting it silently vanishes money the fiction says the player received
      // merging is only safe when the supplied id is absent or names this very stack —
      // an id belonging to a different stack means the model's reference frame is wrong,
      // and silently merging would let a follow-up move of that id drain the wrong stack
      if (existingStack && (!id || id === existingStack.id || !itemById(id))) {
        existingStack.quantity += quantity;
        existingStack.updatedTurn = turnNumber;
      } else if (existingStack) {
        reject("Inventory item id already exists.");
        continue;
      } else {
        if (id && itemById(id)) {
          reject("Inventory item id already exists.");
          continue;
        }
        ledger.inventory.push({
          id: id || newId("item"), name: canonical.name, quantity, holder,
          ...(canonical.state ? { state: canonical.state } : {}), firstTurn: turnNumber, updatedTurn: turnNumber,
        });
      }
      continue;
    }

    const item = itemById(operation.itemId);
    if (!item) {
      reject("Inventory item does not exist.");
      continue;
    }

    if (operation.op === "remove") {
      const quantity = operation.quantity ?? item.quantity;
      if (quantity > item.quantity) {
        reject("Cannot remove more items than the stack holds.");
        continue;
      }
      item.quantity -= quantity;
      item.updatedTurn = turnNumber;
      if (item.quantity === 0) ledger.inventory = ledger.inventory.filter((entry) => entry.id !== item.id);
      continue;
    }

    if (operation.op === "update") {
      if (operation.state !== undefined && operation.clearState) {
        reject("Inventory state cannot be set and cleared together.");
        continue;
      }
      if (operation.name !== undefined && !clean(operation.name)) {
        reject("Inventory name cannot be blank.");
        continue;
      }
      if (operation.name !== undefined) item.name = clean(operation.name);
      if (operation.clearState) delete item.state;
      else if (operation.state !== undefined) {
        const state = clean(operation.state);
        if (state) item.state = state;
      }
      // re-canonicalize so name-carried coin qualifiers never persist raw;
      // otherwise a counterfeit-in-name update would merge into the genuine stack on later adds
      const canonical = canonicalizeCurrency(item.name, item.state);
      item.name = canonical.name;
      if (canonical.state) item.state = canonical.state;
      else if (operation.clearState) delete item.state;
      if (operation.quantity !== undefined) item.quantity = operation.quantity;
      item.updatedTurn = turnNumber;
      // canonical uniqueness holds at every write — but folding immediately would destroy
      // an id later operations in this same patch may still reference: extraction wrote the
      // whole patch against the pre-patch state. defer the fold to the end of the patch.
      pendingFolds.push(item.id);
      continue;
    }

    if (operation.op === "move") {
      if (!targetHolder) {
        reject("Inventory move requires a destination.");
        continue;
      }
      if (operation.state !== undefined && operation.clearState) {
        reject("Inventory state cannot be set and cleared together.");
        continue;
      }
      if (operation.state !== undefined && !clean(operation.state)) {
        reject("Inventory state cannot be blank; clear it explicitly instead.");
        continue;
      }
      const quantity = operation.quantity ?? item.quantity;
      if (quantity > item.quantity) {
        reject("Cannot move more items than the stack holds.");
        continue;
      }
      if (sameHolder(item.holder, targetHolder)) continue;
      const movedState = operation.clearState ? undefined : operation.state !== undefined ? clean(operation.state) : item.state;
      const targetStack = ledger.inventory.find((entry) => entry.id !== item.id && sameStack(entry, item.name, movedState, targetHolder));
      if (quantity === item.quantity && !targetStack) {
        item.holder = targetHolder;
        if (operation.clearState) delete item.state;
        else if (operation.state !== undefined) item.state = clean(operation.state);
        item.updatedTurn = turnNumber;
      } else {
        item.quantity -= quantity;
        item.updatedTurn = turnNumber;
        if (targetStack) {
          targetStack.quantity += quantity;
          targetStack.updatedTurn = turnNumber;
        } else {
          const moved = {
            ...item,
            id: newId("item"),
            quantity,
            holder: targetHolder,
            firstTurn: item.firstTurn,
            updatedTurn: turnNumber,
          };
          if (movedState) moved.state = movedState;
          else delete moved.state;
          ledger.inventory.push(moved);
        }
        if (item.quantity === 0) ledger.inventory = ledger.inventory.filter((entry) => entry.id !== item.id);
      }
    }
  }

  // deferred canonical-uniqueness fold: applied only after every operation in the patch
  // has run against the pre-patch reference frame, so intra-patch id references stay valid
  for (const foldedId of pendingFolds) {
    const folded = ledger.inventory.find((entry) => entry.id === foldedId);
    if (!folded) continue;
    const twin = ledger.inventory.find((candidate) => candidate.id !== folded.id && sameStack(candidate, folded.name, folded.state, folded.holder));
    if (!twin) continue;
    twin.quantity += folded.quantity;
    twin.updatedTurn = turnNumber;
    ledger.inventory = ledger.inventory.filter((entry) => entry.id !== folded.id);
  }

  const patchJournalIds = new Set<string>();
  const collidingJournalIds = new Set((patch.journal ?? []).flatMap((entryPatch) => {
    const id = clean(entryPatch.id);
    return id && ledger.journal.some((entry) => entry.id === id) ? [id] : [];
  }));
  for (const [index, entryPatch] of (patch.journal ?? []).entries()) {
    const reject = (reason: string) => rejectionsPush(rejected, "journal", index, reason);
    const id = clean(entryPatch.id);
    const text = clean(entryPatch.text);
    if (!id || !text) {
      reject("Journal id and text are required.");
      continue;
    }
    if (patchJournalIds.has(id)) {
      reject("Journal entry id already exists in this patch.");
      continue;
    }
    patchJournalIds.add(id);
    if (collidingJournalIds.has(id)) {
      reject("Journal entry id collides with an existing memory; choose a unique id.");
      continue;
    }
    if (!journalKinds.has(entryPatch.kind) || !provenances.has(entryPatch.provenance)) {
      reject("Journal kind or provenance is invalid.");
      continue;
    }
    if (!Number.isSafeInteger(entryPatch.importance) || entryPatch.importance < 1 || entryPatch.importance > 5) {
      reject("Journal importance must be an integer from 1 to 5.");
      continue;
    }
    const locationResolution = entryPatch.locationResolution ?? (entryPatch.locationId ? "exact" as const : undefined);
    if (!locationResolution || !locationResolutions.has(locationResolution)) {
      reject("Journal entries must declare exact, final-scene, or unknown location resolution.");
      continue;
    }
    if (locationResolution === "exact" && !entryPatch.locationId) {
      reject("An exact journal memory requires locationId.");
      continue;
    }
    if (locationResolution === "unknown" && entryPatch.locationId) {
      reject("An unknown-location journal memory cannot carry locationId.");
      continue;
    }
    if (locationResolution === "final-scene" && entryPatch.locationId && entryPatch.locationId !== ledger.playerLocationId) {
      reject("A final-scene journal memory contradicts the final player location.");
      continue;
    }
    const actorIds = uniqueStrings(entryPatch.actorIds?.map(repairCharacterReference));
    const witnessIds = uniqueStrings(entryPatch.witnessIds?.map(repairCharacterReference));
    const informedIds = uniqueStrings(entryPatch.informedIds?.map(repairCharacterReference)).filter((characterId) => !witnessIds.includes(characterId));
    const aboutEntryIds = uniqueStrings(entryPatch.aboutEntryIds);
    const supersedes = uniqueStrings(entryPatch.supersedes);
    const ids = characterIds();
    const invalidCharacter = [...actorIds, ...witnessIds, ...informedIds].find((characterId) => !ids.has(characterId));
    if (invalidCharacter) {
      reject(`Unknown character reference: ${invalidCharacter}.`);
      continue;
    }
    if ((locationResolution === "exact" || locationResolution === "final-scene") && entryPatch.locationId && !locationIds().has(entryPatch.locationId)) {
      reject("Journal location does not exist.");
      continue;
    }
    if ([...aboutEntryIds, ...supersedes].some((entryId) => collidingJournalIds.has(entryId))) {
      reject("Journal reference is ambiguous because a colliding memory id was rejected.");
      continue;
    }
    if (aboutEntryIds.some((entryId) => !ledger.journal.some((entry) => entry.id === entryId))) {
      reject("Journal about-entry reference does not exist.");
      continue;
    }
    if (supersedes.some((entryId) => !ledger.journal.some((entry) => entry.id === entryId && entry.status === "active"))) {
      reject("Only active journal entries can be superseded.");
      continue;
    }
    const participantIds = [...actorIds, ...witnessIds, ...informedIds];
    const eventIncludesPlayer = participantIds.some((characterId) =>
      initialCharacterFacts.find(({ id }) => id === characterId)?.isPlayer || characterFacts.find(({ id }) => id === characterId)?.isPlayer,
    );
    if ((eventIncludesPlayer || locationResolution === "final-scene") && participantIds.some((characterId) => contradictoryOverlapCharacterIds.has(characterId))) {
      reject("A participant has contradictory overlap or endpoint presence state.");
      continue;
    }
    const playerPath = playerId ? pathLocationsById.get(playerId) ?? [] : [];
    const playerSceneStable = Boolean(
      initialPlayerLocationId && initialPlayerLocationId === ledger.playerLocationId &&
      uniqueStrings(playerPath).every((pathLocationId) => pathLocationId === ledger.playerLocationId),
    );
    const participantConflict = (characterId: string, directPerception: boolean) => witnessConflicts(
      initialCharacterFacts.find(({ id: other }) => other === characterId),
      characterFacts.find(({ id: other }) => other === characterId),
      entryPatch.locationId,
      locationResolution,
      initialPlayerLocationId,
      ledger.playerLocationId,
      pathLocationsById.get(characterId) ?? [],
      directPerception,
      sceneOverlapsById.get(characterId),
      finalSceneOverlapsById.get(characterId),
      locationSceneOverlapsById.get(characterId) ?? [],
      eventIncludesPlayer,
      playerSceneStable,
    );
    const inaccessibleParticipant = actorIds.find((characterId) => participantConflict(characterId, false)) ??
      [...witnessIds, ...informedIds].find((characterId) => participantConflict(characterId, true));
    if (inaccessibleParticipant) {
      reject("An actor or witness was absent throughout or has a different established location.");
      continue;
    }

    const duplicate = ledger.journal.some((entry) => entry.turnNumber === turnNumber && entry.kind === entryPatch.kind && normalized(entry.text) === normalized(text));
    if (duplicate) continue;
    // social impact is auxiliary metadata: sanitize rather than reject the memory over it
    const impact = entryPatch.socialImpact;
    // a character's disposition can only shift from what they perceived or learned —
    // targets without access to the memory are sanitized out, never rejected over
    const impactAccess = new Set([...actorIds, ...witnessIds, ...informedIds]);
    const clampAxis = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value !== 0 ? Math.max(-3, Math.min(3, value)) : undefined;
    const impactTargets = (impact?.targets ?? []).flatMap((target) => {
      const targetId = target.id ? repairCharacterReference(target.id) : undefined;
      if (!targetId || !ids.has(targetId) || !impactAccess.has(targetId)) return [];
      const axes = {
        ...(clampAxis(target.trust) !== undefined ? { trust: clampAxis(target.trust) } : {}),
        ...(clampAxis(target.warmth) !== undefined ? { warmth: clampAxis(target.warmth) } : {}),
        ...(clampAxis(target.respectFear) !== undefined ? { respectFear: clampAxis(target.respectFear) } : {}),
      };
      return Object.keys(axes).length ? [{ id: targetId, ...axes }] : [];
    });
    const socialImpact = impactTargets.length ? { targets: impactTargets } : undefined;
    ledger.journal.push({
      id,
      turnNumber,
      kind: entryPatch.kind,
      text,
      provenance: entryPatch.provenance,
      actorIds,
      witnessIds,
      informedIds,
      ...(locationResolution === "exact" && entryPatch.locationId ? { locationId: entryPatch.locationId } :
        locationResolution === "final-scene" && ledger.playerLocationId ? { locationId: ledger.playerLocationId } : {}),
      importance: entryPatch.importance,
      tags: uniqueStrings(entryPatch.tags).map((tag) => tag.toLowerCase()),
      aboutEntryIds,
      status: "active",
      supersedes,
      ...(socialImpact ? { socialImpact } : {}),
      createdAt,
    });
    for (const oldId of supersedes) {
      const old = ledger.journal.find((entry) => entry.id === oldId);
      if (old) {
        old.status = "superseded";
        old.supersededBy = id;
      }
    }
  }

  for (const [index, entryId] of (patch.retractJournalIds ?? []).entries()) {
    if (collidingJournalIds.has(entryId)) {
      rejectionsPush(rejected, "journal", index, "Journal retraction is ambiguous because a colliding memory id was rejected.");
      continue;
    }
    const entry = ledger.journal.find((candidate) => candidate.id === entryId);
    if (!entry || entry.status !== "active") {
      rejectionsPush(rejected, "journal", index, "Only an existing active journal entry can be retracted.");
      continue;
    }
    entry.status = "revoked";
  }

  const initialById = new Map(initialCharacterFacts.map((character) => [character.id, character]));
  const knowledgeSourceAccessible = (target: CharacterFacts, knowledge: KnowledgePatch, playerSceneOverlap: PlayerSceneOverlap | undefined): string | null => {
    const text = clean(knowledge.text);
    if (!text) return "Knowledge text cannot be blank.";
    const sourceEntryId = clean(knowledge.sourceEntryId);
    if (knowledge.sourceEntryId !== undefined && !sourceEntryId) return "Knowledge source entry id cannot be blank.";
    if (sourceEntryId) {
      if (collidingJournalIds.has(sourceEntryId)) return "Knowledge source is ambiguous because a colliding memory id was rejected.";
      const source = ledger.journal.find((entry) => entry.id === sourceEntryId);
      if (!source || source.status !== "active") return "Knowledge source must be an active journal entry.";
      if (![...source.witnessIds, ...source.informedIds].includes(target.id)) {
        return "Knowledge source is not accessible to the character.";
      }
      return null;
    }
    if (playerSceneOverlap === "none") return "Unsourced knowledge requires player-scene overlap; cite an accessible journal memory.";
    const initial = initialById.get(target.id);
    if (target.isPlayer || initial?.presentInScene === true || target.presentInScene === true) return null;
    return "Unsourced knowledge requires the character to be plausibly present; cite an accessible journal memory.";
  };

  for (const pending of pendingKnowledge) {
    const additions: string[] = [];
    for (const knowledge of pending.additions) {
      const invalid = knowledgeSourceAccessible(pending.target, knowledge, pending.playerSceneOverlap);
      if (invalid) {
        rejectionsPush(rejected, "characters", pending.index, invalid);
        continue;
      }
      additions.push(knowledge.text);
    }
    pending.target.knownFacts = mergeFacts(pending.target.knownFacts, additions);

    const ignoranceRemovals: string[] = [];
    for (const knowledge of pending.ignoranceRemovals) {
      const invalid = knowledgeSourceAccessible(pending.target, knowledge, pending.playerSceneOverlap);
      if (invalid) {
        rejectionsPush(rejected, "characters", pending.index, invalid);
        continue;
      }
      ignoranceRemovals.push(knowledge.text);
    }
    pending.target.ignorantOf = removeStrings(pending.target.ignorantOf, ignoranceRemovals);
  }

  const after = JSON.stringify({ characterFacts, ledger });
  return { characterFacts, ledger, rejected, changed: before !== after };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid ledger update shape.");
  return value as Record<string, unknown>;
}

function optionalString(value: unknown, field: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`Invalid ledger update field: ${field}.`);
  return value;
}

function optionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new Error(`Invalid ledger update field: ${field}.`);
  return value;
}

function optionalNumber(value: unknown, field: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ledger update field: ${field}.`);
  return value;
}

function optionalStringArray(value: unknown, field: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) throw new Error(`Invalid ledger update field: ${field}.`);
  return value;
}

function optionalKnowledgeArray(value: unknown, field: string): KnowledgePatch[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error(`Invalid ledger update field: ${field}.`);
  return value.map((item, index) => {
    const knowledge = asRecord(item);
    const text = optionalString(knowledge.text, `${field}.${index}.text`);
    if (!text) throw new Error(`Ledger knowledge requires text at ${field}.${index}.`);
    return { text, sourceEntryId: optionalString(knowledge.sourceEntryId, `${field}.${index}.sourceEntryId`) };
  });
}

function parseHolder(value: unknown, field: string): InventoryHolder | undefined {
  if (value === undefined) return undefined;
  const holder = asRecord(value);
  if (holder.type === "player") return { type: "player" };
  if (holder.type === "character" && typeof holder.characterId === "string") return { type: "character", characterId: holder.characterId };
  if (holder.type === "location" && typeof holder.locationId === "string") return { type: "location", locationId: holder.locationId };
  throw new Error(`Invalid ledger update field: ${field}.`);
}

function parseSocialImpact(value: unknown): { targets?: Array<{ id: string; trust?: number; warmth?: number; respectFear?: number }> } | undefined {
  if (value === undefined) return undefined;
  const record = asRecord(value);
  if (!Array.isArray(record.targets)) return undefined;
  const targets = record.targets.flatMap((entry) => {
    const target = asRecord(entry);
    const id = optionalString(target.id, "socialImpact.targets.id");
    if (!id) return [];
    const out: { id: string; trust?: number; warmth?: number; respectFear?: number } = { id };
    for (const axis of ["trust", "warmth", "respectFear"] as const) {
      const axisValue = target[axis];
      if (typeof axisValue === "number" && Number.isFinite(axisValue)) out[axis] = axisValue;
    }
    return [out];
  });
  return targets.length ? { targets } : undefined;
}

export function parseCampaignLedgerPatch(value: unknown): CampaignLedgerPatch {
  const root = asRecord(value);
  const patch: CampaignLedgerPatch = {};

  if (root.locations !== undefined) {
    if (!Array.isArray(root.locations)) throw new Error("Invalid ledger locations.");
    patch.locations = root.locations.map((entry, index) => {
      const location = asRecord(entry);
      const id = optionalString(location.id, `locations.${index}.id`);
      const label = optionalString(location.label, `locations.${index}.label`);
      if (!id || !label) throw new Error("Ledger locations require id and label.");
      return { id, label };
    });
  }

  patch.playerLocationId = optionalString(root.playerLocationId, "playerLocationId");
  patch.clearPlayerLocation = optionalBoolean(root.clearPlayerLocation, "clearPlayerLocation");

  if (root.characters !== undefined) {
    if (!Array.isArray(root.characters)) throw new Error("Invalid ledger characters.");
    patch.characters = root.characters.map((entry, index) => {
      const character = asRecord(entry);
      const id = optionalString(character.id, `characters.${index}.id`);
      if (!id) throw new Error("Ledger characters require id.");
      const presence = optionalString(character.presence, `characters.${index}.presence`);
      if (presence !== undefined && !["present", "absent", "unknown"].includes(presence)) throw new Error("Invalid character presence.");
      const playerSceneOverlap = optionalString(character.playerSceneOverlap, `characters.${index}.playerSceneOverlap`);
      if (playerSceneOverlap !== undefined && !["throughout", "partial", "none", "unknown"].includes(playerSceneOverlap)) throw new Error("Invalid character player-scene overlap.");
      const finalSceneOverlap = optionalString(character.finalSceneOverlap, `characters.${index}.finalSceneOverlap`);
      if (finalSceneOverlap !== undefined && !["throughout", "partial", "none", "unknown"].includes(finalSceneOverlap)) throw new Error("Invalid character final-scene overlap.");
      const sceneOverlaps = character.sceneOverlaps === undefined ? undefined : (() => {
        if (!Array.isArray(character.sceneOverlaps)) throw new Error("Invalid character scene overlaps.");
        return character.sceneOverlaps.map((sceneOverlapValue, sceneOverlapIndex) => {
          const sceneOverlap = asRecord(sceneOverlapValue);
          const locationId = optionalString(sceneOverlap.locationId, `characters.${index}.sceneOverlaps.${sceneOverlapIndex}.locationId`);
          const overlap = optionalString(sceneOverlap.overlap, `characters.${index}.sceneOverlaps.${sceneOverlapIndex}.overlap`);
          if (!locationId || !overlap || !["throughout", "partial", "none", "unknown"].includes(overlap)) throw new Error("Invalid character scene overlap.");
          return { locationId, overlap: overlap as PlayerSceneOverlap };
        });
      })();
      return {
        id,
        name: optionalString(character.name, `characters.${index}.name`),
        role: optionalString(character.role, `characters.${index}.role`),
        addKnownFacts: optionalKnowledgeArray(character.addKnownFacts, `characters.${index}.addKnownFacts`),
        removeKnownFacts: optionalStringArray(character.removeKnownFacts, `characters.${index}.removeKnownFacts`),
        addIgnorantOf: optionalStringArray(character.addIgnorantOf, `characters.${index}.addIgnorantOf`),
        removeIgnorantOf: optionalKnowledgeArray(character.removeIgnorantOf, `characters.${index}.removeIgnorantOf`),
        visualAnchor: optionalString(character.visualAnchor, `characters.${index}.visualAnchor`),
        clearVisualAnchor: optionalBoolean(character.clearVisualAnchor, `characters.${index}.clearVisualAnchor`),
        locationId: optionalString(character.locationId, `characters.${index}.locationId`),
        clearLocation: optionalBoolean(character.clearLocation, `characters.${index}.clearLocation`),
        pathLocationIds: optionalStringArray(character.pathLocationIds, `characters.${index}.pathLocationIds`),
        playerSceneOverlap: playerSceneOverlap as PlayerSceneOverlap | undefined,
        sceneOverlaps,
        finalSceneOverlap: finalSceneOverlap as PlayerSceneOverlap | undefined,
        presence: presence as PresencePatch | undefined,
        agenda: (() => {
          if (character.agenda === undefined) return undefined;
          const raw = asRecord(character.agenda);
          const agenda = {
            want: optionalString(raw.want, `characters.${index}.agenda.want`),
            scheme: optionalString(raw.scheme, `characters.${index}.agenda.scheme`),
            leverage: optionalString(raw.leverage, `characters.${index}.agenda.leverage`),
            progress: optionalString(raw.progress, `characters.${index}.agenda.progress`),
          };
          return Object.values(agenda).some((value) => value !== undefined) ? agenda : undefined;
        })(),
      };
    });
  }

  if (root.inventory !== undefined) {
    if (!Array.isArray(root.inventory)) throw new Error("Invalid ledger inventory.");
    patch.inventory = root.inventory.map((entry, index) => {
      const operation = asRecord(entry);
      const op = optionalString(operation.op, `inventory.${index}.op`);
      if (!op || !["add", "move", "update", "remove"].includes(op)) throw new Error("Invalid inventory operation.");
      return {
        op: op as InventoryOperation["op"],
        itemId: optionalString(operation.itemId, `inventory.${index}.itemId`),
        id: optionalString(operation.id, `inventory.${index}.id`),
        name: optionalString(operation.name, `inventory.${index}.name`),
        quantity: optionalNumber(operation.quantity, `inventory.${index}.quantity`),
        holder: parseHolder(operation.holder, `inventory.${index}.holder`),
        to: parseHolder(operation.to, `inventory.${index}.to`),
        state: optionalString(operation.state, `inventory.${index}.state`),
        clearState: optionalBoolean(operation.clearState, `inventory.${index}.clearState`),
      };
    });
  }

  if (root.journal !== undefined) {
    if (!Array.isArray(root.journal)) throw new Error("Invalid ledger journal.");
    patch.journal = root.journal.map((entry, index) => {
      const journal = asRecord(entry);
      const id = optionalString(journal.id, `journal.${index}.id`);
      const kind = optionalString(journal.kind, `journal.${index}.kind`);
      const text = optionalString(journal.text, `journal.${index}.text`);
      const provenance = optionalString(journal.provenance, `journal.${index}.provenance`);
      const importance = optionalNumber(journal.importance, `journal.${index}.importance`);
      const locationResolution = optionalString(journal.locationResolution, `journal.${index}.locationResolution`);
      if (!id || !kind || !journalKinds.has(kind as JournalKind) || !text || !provenance || !provenances.has(provenance as LedgerProvenance) || importance === undefined) {
        throw new Error("Journal entries require id, kind, text, provenance, and importance.");
      }
      if (!locationResolution || !locationResolutions.has(locationResolution as JournalLocationResolution)) {
        throw new Error("Journal entries require a valid locationResolution.");
      }
      return {
        id,
        kind: kind as JournalKind,
        text,
        provenance: provenance as LedgerProvenance,
        importance,
        actorIds: optionalStringArray(journal.actorIds, `journal.${index}.actorIds`),
        witnessIds: optionalStringArray(journal.witnessIds, `journal.${index}.witnessIds`),
        informedIds: optionalStringArray(journal.informedIds, `journal.${index}.informedIds`),
        locationId: optionalString(journal.locationId, `journal.${index}.locationId`),
        locationResolution: locationResolution as JournalLocationResolution,
        tags: optionalStringArray(journal.tags, `journal.${index}.tags`),
        aboutEntryIds: optionalStringArray(journal.aboutEntryIds, `journal.${index}.aboutEntryIds`),
        socialImpact: parseSocialImpact(journal.socialImpact),
        supersedes: optionalStringArray(journal.supersedes, `journal.${index}.supersedes`),
      };
    });
  }

  patch.retractJournalIds = optionalStringArray(root.retractJournalIds, "retractJournalIds");
  return patch;
}
