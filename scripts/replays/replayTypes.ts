import type { LedgerRejection } from "../../src/lib/ledger";
import type { CampaignLedger, CharacterFacts, InventoryHolder, InventoryItem, JournalKind, JournalStatus, LedgerProvenance } from "../../src/lib/types";

export interface ReplayTurn {
  turnNumber: number;
  playerInput: string;
  gmRaw: string;
  /** The exact structured extraction returned by the live mechanics model. */
  extraction: unknown;
  /** The reducer rejections observed when this extraction was originally applied. */
  rejected: LedgerRejection[];
  /** Inventory after the original application; runtime-generated ids are mapped back onto replay ids by the test harness. */
  inventoryAfter: InventoryItem[];
  extractedAt: string;
}

export interface JournalExpectation {
  kind?: JournalKind;
  textIncludes: string[];
  provenance?: LedgerProvenance;
  status?: JournalStatus;
  witnessIds?: string[];
  informedIds?: string[];
  absentAudienceIds?: string[];
  supersedes?: string[];
}

export interface InventoryExpectation {
  nameIncludes: string;
  absent?: boolean;
  stackCount?: number;
  quantityTotal?: number;
  holder?: InventoryHolder;
  state?: string;
}

export interface CharacterExpectation {
  id: string;
  locationId?: string;
  presentInScene?: boolean;
  knownFactsInclude?: string[];
  ignorantOfInclude?: string[];
}

export interface ReplayExpectations {
  playerLocationId?: string;
  journal?: JournalExpectation[];
  inventory?: InventoryExpectation[];
  characters?: CharacterExpectation[];
}

export interface ReplayRecording {
  version: 1;
  id: string;
  title: string;
  recordedAt: string;
  source: {
    script: string;
    narrationModel: string;
    mechanicsModel: string;
    note: string;
  };
  initialState: {
    characterFacts: CharacterFacts[];
    ledger: CampaignLedger;
  };
  turns: ReplayTurn[];
  expectations: ReplayExpectations;
}
