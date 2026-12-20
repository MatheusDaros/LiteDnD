// Live probe: what does extraction actually emit for money-changing-hands scenarios,
// and does the reducer merge or fragment? Replicates the round-3 browser failures.
import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { applyLedgerPatch } from "../../src/lib/ledger";
import { createEmptyCampaignLedger, type GameSession, type ModelConfig } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const models = { mechanicsModel: "gemini-3.5-flash-lite", mechanicsThinking: "low" } as unknown as ModelConfig;

function baseSession(): GameSession {
  return {
    id: `inv-probe-${Date.now()}`, title: "probe", worldPrompt: "Low-fantasy medieval port city.",
    characterPrompt: "Rowan, a gambler in debt.", difficulty: "normal",
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    turnCount: 5, currentSceneLabel: "the common room of the Gilded Eel",
    activeMessages: [], ledger: createEmptyCampaignLedger(),
    characterFacts: [
      { id: "pc", name: "Rowan Vale", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "bram", name: "Bram", role: "dockworker", knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "maren", name: "Maren", role: "tavern keeper", knownFacts: [], ignorantOf: [], presentInScene: true },
    ],
  } as unknown as GameSession;
}

const turns = [
  {
    input: "I wager three silver with Bram that I can throw a dart closest to the bullseye. I win.",
    gm: "The dart kisses the bullseye's edge and sticks. Bram curses, digs into his pocket, and slaps three silver coins into Rowan's palm. \"Luck like that doesn't hold, gambler.\"",
  },
  {
    input: "I perform a song for the crowd.",
    gm: "The room claps along, and when the last note fades a dockworker flips a coin onto Rowan's stool — then another. Four copper coins in tips, scattered before him.",
  },
  {
    input: "I perform another song, even better this time.",
    gm: "This time the whole common room is on its feet. Coins rain onto the floorboards — five copper pieces, and Maren herself slides one more across the bar with a rare smile.",
  },
];

const session = baseSession();
let state: { characterFacts: GameSession["characterFacts"]; ledger: ReturnType<typeof createEmptyCampaignLedger> } = {
  characterFacts: session.characterFacts, ledger: createEmptyCampaignLedger(),
};

async function main() {
for (const [i, turn] of turns.entries()) {
    const patch = await extractLedgerUpdate({
      apiKey, model: models.mechanicsModel, thinkingLevel: models.mechanicsThinking,
      session, latestGmRaw: turn.gm, playerInput: turn.input,
    } as never);
    console.log(`\n=== turn ${i + 1}: ${turn.input.slice(0, 50)}`);
    console.log("inventory ops:", JSON.stringify(patch.inventory ?? [], null, 1));
    const applied = applyLedgerPatch(state, patch, i + 1);
    state = { characterFacts: applied.characterFacts, ledger: applied.ledger };
    console.log("ledger inventory:", JSON.stringify(applied.ledger.inventory.map((x) => ({ name: x.name, qty: x.quantity, holder: x.holder, state: x.state })), null, 1));
    if (applied.rejected.length) console.log("REJECTED:", JSON.stringify(applied.rejected, null, 1));
  }
  
}
void main();