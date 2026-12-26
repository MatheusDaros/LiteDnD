/* Checks that the player's own words start, change or end conversations as a table would expect.
   Usage: GEMINI_API_KEY=... npm run eval:conversation-shift */
import { assessConversationShift } from "../../src/lib/geminiClient";
import { DEFAULT_MODEL_CONFIG, type GameSession } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const person = (id: string, name: string, role: string) => ({ id, name, role, isPlayer: false, knownFacts: [], ignorantOf: [], presentInScene: true });
const session = (talkingTo: string[]) => ({
  id: "eval", currentSceneLabel: "Customs shed on the harbor, past midnight",
  characterFacts: [
    { id: "pc", name: "Rook", role: "burglar", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
    person("serah", "Serah Vale", "smuggler and informant"), person("orsin", "Dockmaster Orsin", "keeper of the harbor ledger"),
  ],
  activeMessages: [{ id: "m1", role: "gm", turnNumber: 1, rawText: "Serah Vale leans on the crates by the door. Dockmaster Orsin sits by the stove with the ledger on his knees.", prose: "", createdAt: "" }],
  ...(talkingTo.length ? { activeDialogue: { participantIds: talkingTo, startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 1 } } : {}),
}) as unknown as GameSession;

const cases: Array<[talkingTo: string[], input: string, expected: string]> = [
  [[], "I sit down across from Serah and ask her what she knows about the bells", "+serah"],
  [[], "I walk over to the dockmaster. \"Got a minute? I want to talk about that ledger.\"", "+orsin"],
  [[], "I pull Serah and Orsin together and ask them both who rang the third bell", "+orsin+serah"],
  [[], "chat up serah", "+serah"],
  [[], "I nod to Serah as I pass and slip out the back", ""],
  [[], "I lift the key ring from Orsin's belt", ""],
  [[], "I watch Serah from behind the crates", ""],
  [[], "I search the shelves for the harbor map", ""],
  [[], "\"Get down!\" I shout to Serah and dive behind the stove", ""],
  [[], "I punch Orsin in the jaw", "danger"],
  [["serah"], "\"And who paid you to stay quiet?\"", ""],
  [["serah"], "I say nothing and hold her gaze", ""],
  [["serah"], "I ask her what she thinks of Orsin", ""],
  [["serah"], "I glance over at Orsin to see if he's listening", ""],
  [["serah"], "I wave Orsin over. \"You should hear this.\"", "+orsin"],
  [["serah"], "\"Orsin, is that true?\"", "+orsin"],
  [["serah"], "\"Thanks, Serah. I'll be in touch.\" I head out into the rain", "end"],
  [["serah"], "I walk away from her and start searching the shelves", "end"],
  [["serah"], "I slam my knife into the table. \"Try again.\"", ""],
  [["serah", "orsin"], "\"Serah, give us a moment alone, would you?\" I wait until she's outside, then turn back to Orsin", "-serah"],
  [["serah", "orsin"], "\"Serah, what do you say to that?\"", ""],
  [["serah", "orsin"], "I send Orsin off to fetch the ledger and keep talking to Serah", "-orsin"],
  [["serah", "orsin"], "I bid them both good night and leave", "end"],
  [["serah"], "I draw my knife and lunge at her", "danger"],
  [[], "I kick the door open and charge the three armed guards outside", "danger"],
  [[], "I jump off the pier into the storm to swim after the ship", "danger"],
  [[], "I pick the lock on the strongbox", ""],
  [[], "I open the door and look outside", ""],
  [[], "I climb onto the shed roof for a better view", ""],
  [[], "I warm my hands at the stove", ""],
];

async function main() {
  let right = 0; let total = 0;
  for (const [talkingTo, input, expected] of cases) {
    const runs = await Promise.all([1, 2, 3].map(async () => {
      const started = Date.now();
      const shift = await assessConversationShift({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: session(talkingTo), playerInput: input });
      return { ms: Date.now() - started, got: shift.danger ? "danger" : shift.ends ? "end" : [...shift.joining.map((id) => `+${id}`), ...shift.leaving.map((id) => `-${id}`)].sort().join("") };
    }));
    const passed = runs.filter(({ got }) => got === expected).length;
    right += passed; total += runs.length;
    console.log(passed === runs.length ? "ok  " : "MISS", `${passed}/${runs.length}`, `${Math.max(...runs.map(({ ms }) => ms))}ms`, `want "${expected}" got`, JSON.stringify([...new Set(runs.map(({ got }) => got))]), input);
  }
  console.log(`${right}/${total}`);
}
void main();
