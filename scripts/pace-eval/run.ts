/* Plays whole conversations and fights through the production turn path, measures how much narration
   each turn carries, and prints the transcript to read.
   Usage: GEMINI_API_KEY=... npm run eval:pace -- [scene filter] */
import { mkdirSync, writeFileSync } from "node:fs";
import { bakePlayerAction } from "../../src/lib/geminiClient";
import { stripDialogueMarkup } from "../../src/lib/dialogue";
import { activeDanger } from "../../src/lib/danger";
import type { DiceOutcomeTier } from "../../src/lib/dice";
import { DEFAULT_MODEL_CONFIG, createEmptyCampaignLedger, type CharacterFacts, type DangerReading, type GameSession } from "../../src/lib/types";
import { enterDialogue, exitDialogue, runDialogueExchange } from "../../src/components/turnPipeline";
import { createSessionAccess, playHeadlessTurn, type HeadlessContext } from "../headless-engine/driver";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const person = (id: string, name: string, role: string, over: Partial<CharacterFacts> = {}) => ({ id, name, role, knownFacts: [], ignorantOf: [], presentInScene: true, ...over }) as CharacterFacts;
const campaign = (world: string, scene: string, people: CharacterFacts[], prose: string, danger?: DangerReading): HeadlessContext => ({
  ...createSessionAccess({
    id: crypto.randomUUID(), title: "Pace", createdAt: "", updatedAt: "", difficulty: "normal", worldPrompt: world, characterPrompt: `${people[0].name}, ${people[0].role}.`,
    ledger: createEmptyCampaignLedger(), currentSceneLabel: scene, chapters: [], narrationTweaks: [], recentSceneImageIds: [], gmChat: [], visualContinuityLedger: "", pendingCompression: null,
    turnCount: 1, characterFacts: people,
    activeMessages: [{ id: "m1", role: "gm", turnNumber: 1, rawText: prose, prose, createdAt: "", danger }],
  } as GameSession),
  apiKey, models: DEFAULT_MODEL_CONFIG, setupCostMeasurements: [],
});

// long, atmospheric earlier prose on purpose: this is what pulls the next turns toward its own length
const shedProse = "The air in the customs shed is thick with brine, old cedar, and the sharp smoke of the small iron stove. Outside, the harbor laps at the quay and masts creak in the dark. A single lantern hangs from the low beam and throws long shadows toward the oak doors.\n\nDockmaster Orsin sits heavily on his stool, a broad man with scarred knuckles, the harbor ledger open on his knees. He turns a page with one thick finger, then stops and squints up into the lantern light.\n\n“Shed's closed, friend. Whatever you're looking for, you've missed the tide.”";
const shed = () => campaign("A foggy harbor city of smugglers and watchmen. No magic.", "A lamp-lit customs shed at midnight", [
  person("pc", "Rook", "burglar with a dagger", { isPlayer: true }),
  person("orsin", "Orsin", "dockmaster and keeper of the ledger", { knownFacts: ["The third bell was rung for a smuggler's boat"], agenda: { want: "keep his bribes hidden", scheme: "send snoops away", leverage: "he controls the berths", progress: "nobody suspects him yet" } } as Partial<CharacterFacts>),
], shedProse);
const wolves = () => campaign("A cold northern forest. No magic.", "A snowbound forest road at dusk", [person("pc", "Mara", "trapper with a hatchet and a torch", { isPlayer: true })],
  "Snow comes down in slow, heavy flakes and swallows the sound of the road. The pines stand black on both sides, their lower branches bent to the ground, and the last light is going out of the sky behind the ridge.\n\nThree grey shapes slip out between the trunks. The first wolf lowers its head, ribs showing through its winter coat, and begins to circle. The other two spread wide, paws silent in the powder, until Mara's back is to an overturned cart.",
  { title: "Pack of wolves", status: "Three circling you" });

const beach = () => campaign("A quiet fishing coast. No magic.", "A sunny beach below the village", [
  person("pc", "Rook", "traveler with a dagger", { isPlayer: true }),
  person("tessa", "Tessa", "net-mender", { knownFacts: ["She hid the stolen compass in her net basket", "The Gull sails at dawn"], agenda: { want: "sell the compass before anyone asks", scheme: "deny ever seeing it", leverage: "nobody saw her", progress: "the buyer comes tonight" } } as Partial<CharacterFacts>),
], "The tide is out and the sand is warm. Tessa sits cross-legged on an upturned skiff with a torn net over her knees, working a wooden needle through the mesh. She looks up and nods.\n\n“Morning. Mind the hooks.”");

type Beat = { input: string; force?: DiceOutcomeTier; startsDanger?: boolean };
const scenes: Record<string, { start: () => HeadlessContext; talk?: string[]; beats: Beat[] }> = {
  conversation: { start: shed, talk: ["orsin"], beats: [
    { input: "I sit down across from him. \"Got a minute? I want to talk about that ledger.\"" },
    { input: "I ask him who rang the third bell" }, { input: "I slide two silver coins across the desk and say nothing" },
    { input: "I tell him the watch already knows about the bell" }, { input: "\"Then who should I be asking?\"" },
  ] },
  "small talk on the beach": { start: beach, talk: ["tessa"], beats: [
    { input: "I sit down in the sand and say it's lovely weather" }, { input: "I ask if it's always this warm here" },
    { input: "I ask what she likes to eat around here" }, { input: "I tell her my village only ever had rain" }, { input: "I ask how long she's been mending nets" },
  ] },
  "lie and threat on the beach": { start: beach, talk: ["tessa"], beats: [
    { input: "I ask her if she has seen a brass compass" }, { input: "I lean in close and tell her people who lie to me lose fingers" },
    { input: "I smile, brush the sand from her sleeve and tell her she has beautiful eyes" }, { input: "I lie that the harbor watch sent me and already knows everything" },
  ] },
  "punch starts a fight": { start: shed, beats: [
    { input: "I punch Orsin in the jaw", startsDanger: true, force: "success" }, { input: "I kick the stool out from under him" }, { input: "I grab the ledger and shove past him to the door" },
  ] },
  "crucial moment": { start: wolves, beats: [
    { input: "I sidestep and jab the torch at the nearest wolf", force: "success" }, { input: "I throw myself at the lead wolf and drive the hatchet into its skull to break the pack", force: "criticalSuccess" },
  ] },
  wolves: { start: wolves, beats: [
    { input: "I swing the torch at the nearest wolf", force: "success" }, { input: "I back up onto the cart", force: "failure" },
    { input: "I bury the hatchet in the one that jumps at me", force: "success" }, { input: "I hurl the torch into the lead wolf's face and scream", force: "success" },
  ] },
};

const count = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}’'-]*/gu)?.length ?? 0;
/** Words and sentences outside speech. In a conversation, speech is everything on a "NAME:" line except its italic or bracketed beats. */
function narration(prose: string, talking: boolean) {
  const plain = stripDialogueMarkup(prose);
  const outside = talking
    ? [...plain.matchAll(/\*([^*]+)\*|\[([^\]]+)\]/gu)].map((match) => match[1] ?? match[2]).join(". ")
    : plain.replace(/“[^”]*”|"[^"]*"/gu, " ");
  return { words: count(outside), sentences: outside.split(/[.!?…]+/u).filter((part) => count(part)).length, total: count(plain) };
}

async function play(name: string) {
  const { start, talk, beats } = scenes[name];
  const context = start();
  const settings = { apiKey, models: context.models, read: context.read, update: context.update };
  if (talk && !await enterDialogue({ ...settings, participantIds: talk })) throw new Error("The conversation did not open.");
  const turns: Array<{ mode: string; input: string; prose: string; narration: ReturnType<typeof narration>; danger?: DangerReading; seconds: number }> = [];
  for (const { input, force, startsDanger } of beats) {
    const before = context.read();
    const danger = activeDanger(before) || startsDanger;
    const started = Date.now();
    if (before.activeDialogue) {
      const baked = await bakePlayerAction({ apiKey, model: context.models.mechanicsModel, input, characterName: before.characterFacts[0].name, sceneExcerpt: before.activeMessages.at(-1)?.prose.slice(-600) }).catch(() => input);
      const { interrupted } = await runDialogueExchange({ ...settings, session: before, input: baked, typedInput: input, onProse: () => {} });
      if (interrupted) await exitDialogue({ ...settings, interrupted: true });
    } else {
      const options = { onFactsError: (kind: string) => console.log(`   (${kind})`), startsDanger };
      // a check that never needed a roll cannot be forced
      await playHeadlessTurn(context, input, { ...options, forceOutcome: force });
    }
    const added = context.read().activeMessages.slice(before.activeMessages.length).filter(({ role }) => role === "gm");
    for (const message of added) turns.push({ mode: message.dialogue ? "talk" : message.closingBeat ? "closing" : danger ? "danger" : "story", input, prose: message.prose, narration: narration(message.prose, Boolean(message.dialogue)), danger: message.danger, seconds: Math.round((Date.now() - started) / 1000) });
  }
  if (context.read().activeDialogue) {
    await exitDialogue(settings);
    const last = context.read().activeMessages.at(-1);
    if (last?.closingBeat) turns.push({ mode: "closing", input: "(leaves)", prose: last.prose, narration: narration(last.prose, false), seconds: 0 });
  }
  return turns;
}

async function main() {
  const only = process.argv[2] ?? "";
  const all: Awaited<ReturnType<typeof play>> = [];
  const report: Record<string, unknown> = {};
  for (const name of Object.keys(scenes).filter((name) => name.includes(only))) {
    console.log(`\n===== ${name}`);
    try {
      const turns = await play(name);
      report[name] = turns; all.push(...turns);
      for (const { mode, input, prose, narration: { words, sentences, total }, danger, seconds } of turns) {
        console.log(`\n> ${input}\n[${mode}: ${words} narration words in ${sentences} sentences, ${total} words in all, ${seconds}s${danger ? `, ${danger.ended ? `ended: ${danger.outcome ?? ""}` : danger.status}` : ""}]\n${stripDialogueMarkup(prose)}`);
      }
    } catch (error) { console.log(`FAILED ${String(error)}`); report[name] = String(error); }
  }
  console.log("\n===== narration per turn");
  for (const mode of ["talk", "danger", "closing", "story"]) {
    const words = all.filter((turn) => turn.mode === mode).map((turn) => turn.narration.words).sort((a, b) => a - b);
    if (words.length) console.log(`${mode}: ${words.length} turns, ${words.filter((n) => !n).length} with no narration, median ${words[Math.floor(words.length / 2)]} words, longest ${words.at(-1)}`);
  }
  mkdirSync("scripts/pace-eval/results", { recursive: true });
  writeFileSync("scripts/pace-eval/results/latest.json", JSON.stringify(report, null, 2));
}
void main();
