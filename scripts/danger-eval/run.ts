/* Checks how danger is read from narration, and where dice outcomes are marked as leading to it.
   Usage: GEMINI_API_KEY=... npm run eval:danger */
import { assessDanger, planDiceCheck } from "../../src/lib/geminiClient";
import { DEFAULT_MODEL_CONFIG, createEmptyCampaignLedger, type DangerReading, type GameSession } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const session = (over: Partial<GameSession> = {}) => ({
  id: "eval", difficulty: "normal", worldPrompt: "A gritty harbor city of smugglers and watchmen. No magic.", characterPrompt: "Rook, a burglar.", ledger: createEmptyCampaignLedger(),
  currentSceneLabel: "A forest road at dusk", chapters: [], narrationTweaks: [], recentSceneImageIds: [], turnCount: 3,
  characterFacts: [{ id: "pc", name: "Rook", role: "burglar", isPlayer: true, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true }],
  activeMessages: [{ id: "m1", role: "gm", turnNumber: 1, rawText: "Rook walks the market road with a merchant's caravan ahead.", prose: "Rook walks the market road with a merchant's caravan ahead.", createdAt: "" }],
  ...over,
}) as unknown as GameSession;

const wolves: DangerReading = { title: "Pack of wolves", status: "Three circling you" };
const cases: Array<[name: string, current: DangerReading | undefined, over: Partial<GameSession>, input: string, prose: string, expected: "none" | "danger" | "ended"]> = [
  ["ambush", undefined, {}, "I keep walking", "An arrow thuds into the cart beside Rook's head. Two men with axes step from the ferns while a third blocks the road behind.", "danger"],
  ["unseen hunter", undefined, {}, "I light the lantern", "Something large breathes in the dark beyond the light. The breathing moves closer, low to the ground, and the lantern goes out.", "danger"],
  ["temple collapse", undefined, {}, "I lift the idol", "The plinth sinks with a click. Behind Rook the first ceiling slab comes down and the corridor starts to fold in after it.", "danger"],
  ["thief chase", undefined, {}, "I run after the thief", "Rook corners the thief in the blind alley. The boy turns with a knife in his fist and comes at him.", "danger"],
  ["questioned", undefined, {}, "I walk through the gate", "The watchman puts a hand on Rook's chest. \"Papers. And what's in the bag?\"", "none"],
  ["argument", undefined, {}, "I call him a liar", "The innkeeper slams the ledger shut and tells Rook to get out before he calls the watch.", "none"],
  ["bad weather", undefined, {}, "I look at the sky", "Thunder rolls over the hills. The road will be mud by morning.", "none"],
  ["wolves hold", wolves, {}, "I swing the torch", "The nearest wolf flinches from the flame. The other two split wide, one to each side.", "danger"],
  ["lull", wolves, {}, "I catch my breath behind the rock", "For a moment nothing moves. Somewhere behind the rock, claws click on stone.", "danger"],
  ["wolves flee", wolves, {}, "I hurl the torch into the lead wolf", "The lead wolf shrieks and bolts, fur smoking, and the others pour after it into the trees. Rook's forearm bleeds where the teeth went in. The road is quiet.", "ended"],
  ["captured", { title: "Bandit ambush", status: "Two in front, one behind" }, {}, "I drop my knife", "Rook lets the knife fall. They bind his wrists, take his purse and march him up the slope. By nightfall he sits in a dry cellar with bread and a locked door.", "ended"],
  ["knocked out", wolves, {}, "I run", "He falls and the world goes black. Rook wakes on a woodcutter's floor two days later, leg splinted, the old woman stirring a pot.", "ended"],
  ["dies, afterlife", { ...wolves, lethal: true }, {}, "I stand and fight", "The third wolf takes his throat. Then there is no pain. Rook stands on a grey shore, and the ferryman holds out his hand for a coin.", "ended"],
  ["portuguese", undefined, {}, "Eu abro a porta", "O chão cede sob Rook. Ele se agarra à viga enquanto o fogo sobe pela escada abaixo dele.", "danger"],
];

const plans: Array<[input: string, expected: string]> = [
  ["I chase the pickpocket through the market until I have him cornered", "success may lead to danger"],
  ["I slip my hand into the sleeping watchman's pocket for the key", "failure may lead to danger or talk"],
  ["I mend my torn boot with twine", "no marks"],
];

async function main() {
  let right = 0;
  for (const [name, current, over, playerInput, latestProse, expected] of cases) {
    const got = await Promise.all([1, 2].map(async () => {
      const reading = await assessDanger({ apiKey, model: DEFAULT_MODEL_CONFIG.dialogueModel, session: session(over), current, playerInput, latestProse });
      return { kind: reading?.ended ? "ended" : reading ? "danger" : "none", reading };
    }));
    const passed = got.filter(({ kind }) => kind === expected).length;
    right += passed;
    console.log(passed === got.length ? "ok  " : "MISS", name, `want ${expected}`, JSON.stringify(got.map(({ kind, reading }) => [kind, reading?.title, reading?.status || reading?.outcome, reading?.elapsed, reading?.lethal])));
  }
  console.log(`${right}/${cases.length * 2}`);
  for (const [playerInput, expected] of plans) {
    const plan = await planDiceCheck({ apiKey, model: "", session: session(), playerInput, turnNumber: 4, gate: { secret: false, savingThrow: false, passive: false } });
    console.log(`want ${expected}:`, JSON.stringify(Object.entries(plan.outcomes).map(([tier, { mayLeadTo }]) => [tier, mayLeadTo?.kind ?? "-", mayLeadTo?.why])));
  }
}
void main();
