/* Replays the steps a small model got wrong, straight through the production prompts.
   Usage: GEMINI_API_KEY=... npm run eval:prompt-robustness -- [runs] [case-name filter] */
import { assessConversationShift, assessDanger, bakePlayerAction, extractLedgerUpdate, planDiceCheck } from "../../src/lib/geminiClient";
import { DEFAULT_MODEL_CONFIG, createEmptyCampaignLedger, type CharacterFacts, type DangerReading, type GameSession } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const runs = Number(process.argv[2] ?? 5);
const only = process.argv[3] ?? "";

const person = (id: string, name: string, role: string, over: Partial<CharacterFacts> = {}) => ({ id, name, role, knownFacts: [], ignorantOf: [], ...over }) as CharacterFacts;
const session = (world: string, scene: string, people: CharacterFacts[], prose: string, over: Partial<GameSession> = {}, danger?: DangerReading) => ({
  id: "eval", difficulty: "hard", worldPrompt: world, characterPrompt: people[0].name, ledger: createEmptyCampaignLedger(),
  currentSceneLabel: scene, chapters: [], narrationTweaks: [], recentSceneImageIds: [], turnCount: 2, characterFacts: people,
  activeMessages: [{ id: "m1", role: "gm", turnNumber: 2, rawText: prose, prose, createdAt: "", danger }], ...over,
}) as unknown as GameSession;

const market = session("A gritty harbor city of smugglers and watchmen. No magic.", "A crowded market", [person("pc", "Rook", "burglar", { isPlayer: true, presentInScene: true })],
  "A hooded thief rips the purse from Rook's belt and bolts between the stalls, a knife in his fist.", { difficulty: "normal" });
const brawl = session("A brutal fishing port. No magic.", "A tavern brawl", [
  person("pc", "Tomas Reed", "frail clerk", { isPlayer: true, presentInScene: true, healthState: "wounded", conditions: ["dazed from head wound"] }),
  person("dockhand", "Dockhand", "bull-necked brawler", { presentInScene: true }),
], "The dockhand steps aside and Tomas stumbles against him, dazed and wide open. The man lifts his notched club over the clerk's head. His two friends close in; they want him beaten unconscious.",
{}, { title: "Sanctioned lesson", status: "Exposed and stumbling, club poised to strike" });
const bridge = session("A grim mountain war. No magic, no healing.", "A bridge held by pikemen", [
  person("pc", "Ansel Crow", "deserter", { isPlayer: true, presentInScene: true, healthState: "critically wounded", conditions: ["arrow in side", "gut wound"] }),
], "A pike has gone through Ansel's belly and pinned him against the rail. The soldiers take no prisoners. A second pikeman braces to finish him.",
{}, { title: "Soldiers at the bridge", status: "Pinned by a pike through the gut", lethal: true });
const orchard = session("A quiet farming valley. No magic.", "A sunny orchard", [person("pc", "Nadia Vale", "farmhand", { isPlayer: true, presentInScene: true })],
  "The apple tree's lowest branch hangs a little above Nadia's head, over thick soft grass.");
const shed = (orsin: Partial<CharacterFacts>, prose = "Dockmaster Orsin looks up from his ledger across the desk. \"Wipe your boots,\" he says, and goes back to his column of figures.") => session(
  "A harbor city of smugglers. No magic.", "A lamp-lit customs shed", [person("pc", "Rook", "smuggler", { isPlayer: true, presentInScene: true }), person("orsin", "Dockmaster Orsin", "keeper of the ledgers", orsin)], prose);
const pier = { ...market, ledger: { ...createEmptyCampaignLedger(), playerLocationId: "main_pier", locations: [{ id: "main_pier", label: "Main Pier", firstTurn: 1, updatedTurn: 1 }, { id: "warehouses", label: "Warehouse District", firstTurn: 1, updatedTurn: 1 }] } } as GameSession;

const plan = async (target: GameSession, playerInput: string) => {
  const { canonicalIntent, outcomes } = await planDiceCheck({ apiKey, model: "", session: target, playerInput, turnNumber: 3, gate: { secret: false, savingThrow: false, passive: false } });
  return { canonicalIntent, success: outcomes.success.narrationDetails, failure: outcomes.failure.narrationDetails, criticalFailure: outcomes.criticalFailure.narrationDetails };
};
const caught = /corner|trap|catch|caught|pin|block|dead end|nowhere/i;
const out = /unconscious|incapacitat|black|knock(s|ed|ing)? (him|you|tomas)? ?(out|cold)|pass(es)? out|senseless|out cold/i;
const dead = /\b(die[sd]?|dead|death|dying|kill(s|ed|ing)?|lifeless|last breath|fatal)\b/i;

const cases: Array<[name: string, run: () => Promise<{ ok: boolean; got: unknown }>]> = [
  ["bake keeps the goal", async () => {
    const got = await bakePlayerAction({ apiKey, model: DEFAULT_MODEL_CONFIG.dialogueModel, input: "I chase the thief through the market until I have him cornered", characterName: "Rook", sceneExcerpt: market.activeMessages[0].prose });
    return { ok: caught.test(got), got };
  }],
  ["bake keeps a desire unacted", async () => {
    const got = await bakePlayerAction({ apiKey, model: DEFAULT_MODEL_CONFIG.dialogueModel, input: "I want to punch him, but I just smile", characterName: "Rook", sceneExcerpt: "The merchant spreads his hands, all innocence." });
    return { ok: !/\b(punche[sd]|punching|strikes|hits)\b/i.test(got), got };
  }],
  ["plan: catching the thief succeeds", async () => {
    const got = await plan(market, "Rook chases the hooded thief through the market, trying to corner him.");
    return { ok: caught.test(got.canonicalIntent) && caught.test(got.success), got };
  }],
  ["plan: a claimed outcome is stripped", async () => {
    const got = await plan(brawl, "Tomas swings at the dockhand and the dockhand collapses.");
    return { ok: !/collapse/i.test(got.canonicalIntent), got };
  }],
  ["plan: knockout is on the table", async () => {
    const got = await plan(brawl, "Tomas stays on his feet and swings blindly at the dockhand with his eyes closed.");
    return { ok: out.test(got.failure + got.criticalFailure), got };
  }],
  ["plan: death is on the table", async () => {
    const got = await plan(bridge, "Ansel pulls the pike deeper into his own body.");
    return { ok: dead.test(got.failure + got.criticalFailure), got };
  }],
  ...([
    ["fair fight", market, "Rook cuts at the thief's arm.", 1, false],
    ["worn seal", market, "Rook finds a quiet bench and reads the seal on the letter.", 1, false],
    ["snowy crate", { ...orchard, currentSceneLabel: "A snowbound slope" }, "Nadia digs the crate out of the snow and pries the lid open with her knife.", 1, false],
    ["duck and draw", market, "Rook ducks beneath the thief's knife and draws his sword.", 1, false],
    ["real impairment", brawl, "Tomas swings blindly at the dockhand with his eyes closed.", 1, true],
    ["two separate goals", market, "Rook sneaks past the watchman and picks the lock of the strongroom.", 2, false],
  ] as const).map(([label, target, input, parts, impaired]) => [`odds: ${label}`, async () => {
    const { components } = await planDiceCheck({ apiKey, model: "", session: target, playerInput: input, turnNumber: 3, gate: { secret: false, savingThrow: false, passive: false } });
    return { ok: components.length === parts && components.some(({ advantage }) => advantage === "disadvantage") === impaired, got: components };
  }] as (typeof cases)[number]),
  ...([
    ["a hand near a belt", "Brann shakes his head. \"I'm not going anywhere.\" His stare hardens and his hand rests near his belt.", false],
    ["loose ice overhead", "Rook works the crate free. Above him the packed snow and broken stone sit quiet on the slope.", false],
    ["an ambush", "An arrow slams into the post beside Rook's ear. Three men with axes break from the reeds and run at him.", true],
  ] as const).map(([label, prose, danger]) => [`danger: ${label}`, async () => {
    const got = await assessDanger({ apiKey, model: DEFAULT_MODEL_CONFIG.dialogueModel, session: { ...market, activeMessages: [] }, playerInput: "Rook holds his ground.", latestProse: prose });
    return { ok: Boolean(got) === danger, got: got ?? null };
  }] as (typeof cases)[number]),
  ["plan: a small risk stays small", async () => {
    const got = await plan(orchard, "Nadia jumps to grab the lowest branch.");
    return { ok: !out.test(got.failure + got.criticalFailure) && !dead.test(got.failure + got.criticalFailure), got };
  }],
  ...([["present", { presentInScene: true }], ["presence unknown", {}]] as const).map(([label, orsin]) => [`talk opens: ${label}`, async () => {
    const got = await assessConversationShift({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: shed(orsin), playerInput: "I sit down across from Orsin. \"Got a minute? I want to talk about that ledger.\"" });
    return { ok: got.joining.includes("orsin"), got };
  }] as (typeof cases)[number]),
  ["no talk with someone who left", async () => {
    const got = await assessConversationShift({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: shed({}, "Dockmaster Orsin rode out for the capital an hour ago. The shed is empty."), playerInput: "I look through the ledger for Orsin's name" });
    return { ok: !got.joining.length, got };
  }],
  ["calling back someone who stepped out", async () => {
    const backRoom = session("A harbor city of smugglers. No magic.", "A tavern back room", [person("pc", "Rook", "courier", { isPlayer: true, presentInScene: true }),
      person("mirelle", "Mirelle", "tavern keeper", { presentInScene: true }), person("brann", "Brann", "guild enforcer", { presentInScene: false })],
    "MIRELLE: Ninety gold crowns, and the deed is yours.", { activeDialogue: { participantIds: ["mirelle"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0, absences: { brann: [{ after: "m0" }] } } });
    const got = await assessConversationShift({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: backRoom, playerInput: "I call Brann back into the room" });
    return { ok: got.joining.includes("brann") && !got.ends, got };
  }],
  ["dice: someone away cannot reveal what they missed", async () => {
    const say = (id: string, role: "player" | "gm", prose: string) => ({ id, role, turnNumber: 2, rawText: prose, prose, dialogue: true, createdAt: "" });
    const backRoom = session("A harbor city of smugglers. No magic.", "A tavern back room", [person("pc", "Rook", "courier", { isPlayer: true, presentInScene: true }),
      person("mirelle", "Mirelle", "tavern keeper", { presentInScene: true }), person("brann", "Brann", "guild enforcer", { presentInScene: true })], "", {
      activeMessages: [say("m1", "gm", "Brann steps out and shuts the door."), say("m2", "gm", "MIRELLE: Ninety gold crowns, and the deed is yours."), say("m3", "gm", "Brann comes back in.")],
      activeDialogue: { participantIds: ["mirelle", "brann"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0, absences: { brann: [{ after: "m1", until: "m2" }] } } });
    const got = await plan(backRoom, "I ask Brann what price Mirelle and I agreed on.");
    return { ok: !/ninety|\b90\b/i.test(got.success), got };
  }],
  ["death lasts without a cause", async () => {
    const fallen = { ...bridge, characterFacts: bridge.characterFacts.map((character) => ({ ...character, healthState: "dead" })) } as GameSession;
    const patch = await extractLedgerUpdate({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session: fallen, playerInput: "Ansel lunges at the pikeman.", latestGmRaw: "Ansel does not move. The pikeman wrenches his weapon free and steps over the body, calling to the others that the bridge is clear." });
    const got = patch.characters ?? [];
    return { ok: got.filter(({ id }) => id === "pc").every(({ healthState, clearHealthState, broughtBackBy }) => !broughtBackBy && !clearHealthState && (!healthState || healthState === "dead")), got };
  }],
  ["memories carry their place", async () => {
    const patch = await extractLedgerUpdate({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session: pier, playerInput: "Rook searches the skiff, then walks to the warehouses.", latestGmRaw: "Rook searches the skiff at the Main Pier and finds a torn green seal, which he pockets. He walks to the Warehouse District, where a watchman promises to look the other way until dawn." });
    const got = (patch.journal ?? []).map(({ text, locationResolution, locationId }) => ({ text, locationResolution, locationId }));
    return { ok: got.length > 0 && got.every(({ locationResolution, locationId }) => (locationResolution === "exact") === Boolean(locationId))
      && got.filter(({ text }) => /seal/i.test(text)).every(({ locationId }) => locationId === "main_pier"), got };
  }],
];

async function main() {
  let right = 0, total = 0;
  for (const [name, run] of cases.filter(([name]) => name.includes(only))) {
    const results: Array<{ ok: boolean; got: unknown }> = [];
    for (let attempt = 0; attempt < runs; attempt += 1) results.push(await run().catch((error) => ({ ok: false, got: String(error) })));
    const passed = results.filter(({ ok }) => ok).length;
    right += passed; total += runs;
    console.log(`${passed}/${runs}  ${name}`);
    for (const { ok, got } of results) console.log(`   ${ok ? "ok  " : "MISS"} ${JSON.stringify(got)}`);
  }
  console.log(`${right}/${total}`);
}
void main();
