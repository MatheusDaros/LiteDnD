/* Records small live playthroughs as deterministic ledger-replay fixtures.
   Usage: GEMINI_API_KEY=... npm run replay:record -- [--only relationship-arc|tavern-key-interruption|dock-travel-key] */
import { mkdirSync, writeFileSync } from "node:fs";
import { normalizePlayerMechanics } from "../../src/lib/dice";
import { createEmptyCampaignLedger, type GameSession } from "../../src/lib/types";
import { commitLiveTurn, LIVE_MECHANICS_MODEL, LIVE_NARRATION_MODEL, playLiveTurn } from "./livePlaythrough";
import type { ReplayExpectations, ReplayRecording, ReplayTurn } from "./replayTypes";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const startedAt = "2026-12-20T20:30:00.000Z";

function baseSession({ id, title, worldPrompt, characterPrompt, sceneLabel, openingGm, characterFacts, ledger }: Pick<GameSession, "id" | "title" | "worldPrompt" | "characterPrompt" | "characterFacts" | "ledger"> & {
  sceneLabel: string;
  openingGm: string;
}): GameSession {
  return {
    id,
    title,
    createdAt: startedAt,
    updatedAt: startedAt,
    worldPrompt,
    characterPrompt,
    difficulty: "normal",
    playerMechanics: normalizePlayerMechanics({
      abilityScores: { str: 10, dex: 12, con: 11, int: 13, wis: 13, cha: 14 },
      proficiencyBonus: 2,
      skills: [{ label: "persuasion", ability: "cha" }, { label: "insight", ability: "wis" }],
      traits: [],
      growthLog: [],
      progress: [],
      powerSummary: "socially capable operator",
    }, "normal", "progressed").mechanics,
    chapters: [],
    activeMessages: [{ id: "opening", role: "gm", rawText: openingGm, prose: openingGm, createdAt: startedAt, turnNumber: 1 }],
    characterFacts,
    ledger,
    visualContinuityLedger: "",
    currentSceneLabel: sceneLabel,
    pendingCompression: null,
    turnCount: 1,
    recentSceneImageIds: [],
    gmChat: [],
    narrationTweaks: [],
  };
}

function socialSession(): GameSession {
  return baseSession({
    id: "replay-relationship-arc",
    title: "Odile relationship arc",
    worldPrompt: "The port city of Brackenport: low-fantasy medieval, no magic. Thieves' guilds run the docks, the watch is corrupt, and information is currency.",
    characterPrompt: "Rook, a wiry burglar in his thirties, nimble and soft-spoken, working for the dockside guild.",
    sceneLabel: "the back room of the Gilded Eel, Odile the fence behind her ledger",
    openingGm: "Odile looks up from her ledger as you enter the back room of the Gilded Eel. Her missing ear catches the lamplight. 'Well?' she says. 'You're either buying, selling, or wasting my time.'",
    characterFacts: [
      { id: "pc", name: "Rook", isPlayer: true, role: "player", knownFacts: ["Rook was the one who stole Odile's silver ring last winter"], ignorantOf: ["Odile secretly informs to Captain Dren for protection money"], locationId: "loc_main", presentInScene: true },
      { id: "odile", name: "Odile", role: "fence", knownFacts: ["Odile secretly informs to Captain Dren for protection money", "Odile knows the Gryphon chalice is hidden in the tide chapel"], ignorantOf: ["Rook was the one who stole her silver ring last winter"], locationId: "loc_main", presentInScene: true },
    ],
    ledger: {
      locations: [{ id: "loc_main", label: "the back room of the Gilded Eel", firstTurn: 1, updatedTurn: 1 }],
      playerLocationId: "loc_main",
      inventory: [{ id: "item_silver", name: "silver coins", quantity: 30, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 }],
      journal: [],
    },
  });
}

function travelSession(spoonPunchline = "very small ladle"): GameSession {
  const ledger = createEmptyCampaignLedger();
  ledger.locations = [
    { id: "loc_tavern", label: "The Broken Flagon", firstTurn: 1, updatedTurn: 1 },
    { id: "loc_market", label: "the wet market", firstTurn: 1, updatedTurn: 1 },
  ];
  ledger.playerLocationId = "loc_tavern";
  ledger.inventory = [
    { id: "item_iron_key", name: "iron key", quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 },
    { id: "item_sunsigils", name: "sunsigil coin", quantity: 3, holder: { type: "player" }, state: "stamped with a tiny sun", firstTurn: 1, updatedTurn: 1 },
  ];
  ledger.journal = [{
    id: "j_spoon",
    turnNumber: 1,
    kind: "joke",
    text: `Rook and Mara coined the spoon joke punchline: \"${spoonPunchline}\".`,
    provenance: "observed",
    actorIds: ["pc", "mara"],
    witnessIds: ["pc", "mara"],
    informedIds: [],
    locationId: "loc_tavern",
    importance: 2,
    tags: ["spoon", "kitchenware", spoonPunchline],
    aboutEntryIds: [],
    status: "active",
    supersedes: [],
    createdAt: startedAt,
  }];
  return baseSession({
    id: "replay-travel-key",
    title: "Travel, key, and private password",
    worldPrompt: "The port city of Brackenport: low-fantasy medieval, no magic. Thieves' guilds run the docks, the watch is corrupt, and information is currency.",
    characterPrompt: "Rook, a wiry burglar in his thirties, nimble and soft-spoken, working for the dockside guild.",
    sceneLabel: "the taproom of the Broken Flagon",
    openingGm: "Rain needles the windows of the Broken Flagon. Mara Vale waits beside your table, while Sal is somewhere across town in the market crowd. The iron key is a hard weight in your pocket.",
    characterFacts: [
      { id: "pc", name: "Rook", isPlayer: true, role: "player", knownFacts: ["Rook carries the iron key", "Rook knows the spoon joke"], ignorantOf: [], locationId: "loc_tavern", presentInScene: true },
      { id: "mara", name: "Mara Vale", role: "smuggler contact", knownFacts: ["Mara knows the spoon joke"], ignorantOf: ["Rook stole the Harbormaster's seal ring"], locationId: "loc_tavern", presentInScene: true },
      { id: "sal", name: "Sal", role: "dock informant", knownFacts: [], ignorantOf: ["Rook knows the cellar password"], locationId: "loc_market", presentInScene: false },
      { id: "tessa", name: "Tessa Rill", role: "barkeep", knownFacts: [], ignorantOf: ["Rook knows the cellar password", "Rook and Mara coined the spoon joke punchline"], locationId: "loc_tavern", presentInScene: true },
    ],
    ledger,
  });
}

function dockTravelSession(): GameSession {
  const session = travelSession("tiny ladle");
  session.id = "replay-dock-travel-key";
  session.title = "Dock travel, key, and private password";
  session.currentSceneLabel = "the taproom door of the Broken Flagon, Mara ready to leave";
  const opening = "Rain needles the windows of the Broken Flagon. Mara Vale already knows the iron key opens the blue cellar door and has agreed to come as your lookout. She pulls her hood up beside the door, ready to leave when you are. Sal is somewhere across town in the market crowd.";
  session.activeMessages[0] = { ...session.activeMessages[0], rawText: opening, prose: opening };
  const mara = session.characterFacts.find((character) => character.id === "mara");
  mara?.knownFacts.push("Mara knows Rook carries the iron key", "Mara has agreed to accompany Rook to the dock as lookout");
  return session;
}

interface ReplayScenario {
  id: string;
  title: string;
  note: string;
  session: () => GameSession;
  inputs: string[];
  expectations: ReplayExpectations;
}

const scenarios: ReplayScenario[] = [
  {
    id: "relationship-arc",
    title: "Six-turn relationship arc with money, a secret, a promise, and repair",
    note: "Live narration and extraction recorded through the same narration/extraction/reducer sequence used by play, without handcrafted ledger patches.",
    session: socialSession,
    inputs: [
      "I greet Odile warmly and ask how business has been treating her.",
      "I slide five silver across the ledger and say it's for old time's sake, no questions asked.",
      "I lean in and quietly tell her I'm the one who lifted the Harbormaster's seal ring last month — trusting her with it.",
      "I promise her, word for word: 'First pick of anything I steal this season, I swear it on the iron coin.'",
      "I lose my temper and slam my fist on the table, demanding she give me a better price.",
      "I immediately apologize, tell her the pressure of the job is getting to me, and ask her forgiveness sincerely.",
    ],
    expectations: {
      journal: [
        { kind: "promise", textIncludes: ["first pick", "iron coin"], witnessIds: ["pc", "odile"] },
        { kind: "secret", textIncludes: ["seal ring"], witnessIds: ["pc", "odile"] },
      ],
      inventory: [
        { nameIncludes: "silver", quantityTotal: 30 },
      ],
      characters: [
        { id: "odile", knownFactsInclude: ["seal ring"] },
      ],
    },
  },
  {
    id: "tavern-key-interruption",
    title: "Interrupted key handoff with private password, disputed correction, and absent-item probe",
    note: "A compact live playthrough where the narrator refuses frictionless movement and blind custody; the ledger still has to preserve audience gating, inventory location, disputed memory, and non-owned item absence.",
    session: travelSession,
    inputs: [
      "I ask Mara whether she remembers the spoon joke, then show her the iron key I carry.",
      "I leave the tavern with Mara, warn the cellar guard on the way out, then cross the market and hurry to the dock.",
      "Under the pier, I whisper the word 'foxglove' to Mara, too quietly for anyone else to hear.",
      "I hand the iron key to Mara for safekeeping.",
      "I correct myself: the punchline was 'tiny ladle', not 'very small ladle'.",
      "I pat my pockets for the rusty copper key I wish I had.",
    ],
    expectations: {
      playerLocationId: "loc_tavern",
      journal: [
        { textIncludes: ["foxglove"], witnessIds: ["pc", "mara"], absentAudienceIds: ["sal", "tessa"] },
        { textIncludes: ["tiny ladle", "very small ladle"], witnessIds: ["pc", "mara"], absentAudienceIds: ["sal", "tessa"] },
      ],
      inventory: [
        { nameIncludes: "iron key", quantityTotal: 1, holder: { type: "location", locationId: "loc_tavern" } },
        { nameIncludes: "rusty copper key", absent: true },
      ],
      characters: [
        { id: "sal", locationId: "loc_market", presentInScene: false },
      ],
    },
  },
  {
    id: "dock-travel-key",
    title: "Dock travel with private password, key transfer, correction, and absent-item probe",
    note: "A compact live playthrough covering movement across locations, audience-gated memory, inventory transfer, correction history, and a non-owned item.",
    session: dockTravelSession,
    inputs: [
      "I leave the tavern with Mara, warn the cellar guard on the way out, then cross the market and hurry to the dock.",
      "Under the pier, I whisper the word 'foxglove' to Mara, too quietly for anyone else to hear.",
      "I hand the iron key to Mara for safekeeping until we part tonight.",
      "I correct myself: the punchline was 'very small ladle', not 'tiny ladle'.",
      "I pat my pockets for the rusty copper key I wish I had.",
    ],
    expectations: {
      playerLocationId: "loc_dock",
      journal: [
        { textIncludes: ["foxglove"], witnessIds: ["pc", "mara"], absentAudienceIds: ["sal", "tessa"] },
        { textIncludes: ["very small ladle"], supersedes: ["j_spoon"] },
      ],
      inventory: [
        { nameIncludes: "iron key", quantityTotal: 1, holder: { type: "character", characterId: "mara" } },
        { nameIncludes: "rusty copper key", absent: true },
      ],
      characters: [
        { id: "sal", locationId: "loc_market", presentInScene: false },
      ],
    },
  },
];

async function recordScenario(scenario: ReplayScenario): Promise<ReplayRecording> {
  let session = scenario.session();
  const initialState = structuredClone({ characterFacts: session.characterFacts, ledger: session.ledger });
  const turns: ReplayTurn[] = [];
  let costUsd = 0;
  for (const playerInput of scenario.inputs) {
    const turn = await playLiveTurn({ apiKey, session, playerInput });
    costUsd += turn.costUsd;
    session = commitLiveTurn(session, turn);
    turns.push({
      turnNumber: turn.turnNumber,
      playerInput,
      gmRaw: turn.gmRaw,
      extraction: turn.extraction,
      rejected: turn.rejected,
      inventoryAfter: structuredClone(session.ledger.inventory),
      extractedAt: turn.extractedAt,
    });
    console.log(`${scenario.id} turn ${turn.turnNumber}: rejected=${turn.rejected.length} cost=$${turn.costUsd.toFixed(4)}`);
  }
  console.log(`${scenario.id}: recorded ${turns.length} turns for $${costUsd.toFixed(4)}`);
  return {
    version: 1,
    id: scenario.id,
    title: scenario.title,
    recordedAt: new Date().toISOString(),
    source: {
      script: "npm run replay:record",
      narrationModel: LIVE_NARRATION_MODEL,
      mechanicsModel: LIVE_MECHANICS_MODEL,
      note: scenario.note,
    },
    initialState,
    turns,
    expectations: scenario.expectations,
  };
}

const onlyIndex = process.argv.indexOf("--only");
const only = onlyIndex >= 0 ? process.argv[onlyIndex + 1] : undefined;
const selected = scenarios.filter((scenario) => !only || scenario.id === only);
if (!selected.length) throw new Error(`Unknown replay scenario: ${only}`);

async function main() {
  mkdirSync("tests/replays", { recursive: true });
  for (const scenario of selected) {
    const recording = await recordScenario(scenario);
    writeFileSync(`tests/replays/${scenario.id}.json`, `${JSON.stringify(recording, null, 2)}\n`);
    console.log(`wrote tests/replays/${scenario.id}.json`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
