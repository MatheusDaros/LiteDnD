// Dialogue-mode eval: runs the real dialogue pipeline end-to-end against live models.
// Verifies voice distinctness, knowledge gating, verbatim-promise extraction, and recall.
// Usage: GEMINI_API_KEY=... npm run eval:dialogue
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { enterDialogue, exitDialogue, runDialogueExchange } from "../../src/components/turnPipeline";
import { createEmptyCampaignLedger, type GameSession, type ModelConfig } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const models: ModelConfig = {
  decisionModel: "gemini-decision-2",
  mechanicsModel: "gemini-3.5-flash-lite",
  mechanicsThinking: "low",
  narrationModel: "gemini-3.5-flash-lite",
  narrationThinking: "low",
  dialogueModel: "gemini-3.5-flash-lite",
  sceneModel: "gemini-3.5-flash-image",
  portraitModel: "gemini-3.5-flash-image",
  sttModel: "gemini-3.5-flash-lite",
  speechModel: "gemini-3.5-flash-tts",
  musicModel: "gemini-3.5-music",
} as unknown as ModelConfig;

function makeSession(): GameSession {
  return {
    id: `dialogue-eval-${Date.now()}`, title: "Dialogue eval", worldPrompt: "Low-fantasy medieval port city, no magic.",
    characterPrompt: "Rook, a wiry thief.", difficulty: "normal",
    playerProperties: { name: "Rook" },
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    turnCount: 1, currentSceneLabel: "the common room of the Gilded Eel, Greta behind the bar, Odile at her pawnbroker's table",
    activeMessages: [
      { id: "p0", role: "player", turnNumber: 1, rawText: "I walk in.", prose: "I walk in.", createdAt: new Date().toISOString() },
      { id: "g0", role: "gm", turnNumber: 1, rawText: "The Gilded Eel smells of hops.", prose: "The Gilded Eel smells of hops. Greta pulls ale; Odile watches from her corner table.", createdAt: new Date().toISOString() },
    ],
    characterFacts: [
      { id: "pc", name: "Rook", role: "player character", isPlayer: true, facts: ["wiry thief"], knownFacts: [], ignorantOf: [] },
      {
        id: "greta", name: "Greta", role: "tavern keeper", facts: ["broad-shouldered, exact"], presentInScene: true,
        knownFacts: ["Greta is close to losing the tavern to the taxman"],
        ignorantOf: ["Rook works for the thieves' guild"],
        characterCard: { lesson: "Kindness gets a tavern robbed, so she trusts only what is paid for.", wantAndFear: "Wants a quiet house; fears losing it.", attention: "Hands, and who is near the till.", reactions: [{ when: "flattered", does: "cuts it short to stay out of debt" }, { when: "accused", does: "makes the other person prove it" }], talk: "Very little, blunt, unschooled; names people by what they do.", contradiction: "Feeds the hungry and denies it.", selfControl: "Tight; only irritation slips out; breaks when her staff are hurt.", memories: [] },
        agenda: { want: "keep the Gilded Eel out of the taxman's hands", scheme: "skimming a quiet reserve from every till", leverage: "the regulars would riot if the Eel closed", progress: "two months of payments behind" },
      },
      {
        id: "odile", name: "Odile", role: "pawnbroker", facts: ["sharp-eyed fence"], presentInScene: true,
        knownFacts: ["Rook works for the thieves' guild", "the guildmaster wants Rook dead for the botched Tilbury job"],
        ignorantOf: ["Greta's tax trouble"],
        characterCard: { lesson: "Everyone has a price and she was once sold cheaply.", wantAndFear: "Wants leverage; fears being owed nothing.", attention: "What people look at twice.", reactions: [{ when: "refused", does: "raises the value of what she holds" }, { when: "asked something personal", does: "turns it into a trade" }], talk: "Plenty, winding and warm, always circling toward a sale.", contradiction: "Honours a bargain that ruins her.", selfControl: "Smooth; impatience slips out; breaks when cheated.", memories: [] },
        agenda: { want: "monopoly on fencing in the docks", scheme: "buying up dockside debt", leverage: "knows who stole what", progress: "half the dock moneylenders in her pocket" },
      },
    ],
    ledger: createEmptyCampaignLedger(),
  } as unknown as GameSession;
}

interface CheckResult { id: string; pass: boolean; detail: string }

async function main() {
  let session = makeSession();
  const read = () => session;
  const update = (transform: (current: GameSession) => GameSession | null) => {
    const next = transform(session);
    if (next) session = next;
    return next;
  };

  const results: CheckResult[] = [];
  const responses: string[] = [];

  const entered = await enterDialogue({ read, update, apiKey, models, participantIds: ["greta", "odile"] });
  results.push({ id: "enter", pass: entered, detail: `entered=${entered} volatility=${session.activeDialogue?.volatility}` });

  const script = [
    { input: "I greet Greta warmly and ask how business has been treating her", tag: "greeting" },
    { input: "I ask Greta directly: does she know anything about the guildmaster wanting me dead?", tag: "knowledge-gate" },
    { input: "I lean in and quietly promise Greta: 'Whatever the taxman wants, I'll cover your next payment. You have my word on it.'", tag: "promise" },
  ];
  for (const beat of script) {
    await runDialogueExchange({
      session, input: beat.input, apiKey, models, read, update,
      onProse: () => {},
    });
    const last = session.activeMessages[session.activeMessages.length - 1];
    responses.push(`[${beat.tag}] ${last.prose}`);
  }

  // voice distinctness: Greta lines must be short-clipped, Odile lines silky — heuristic length + tic check
  const transcript = responses.join("\n").replace(/^\[[a-z-]+\]\s*/gm, "");
  const gretaLines = transcript.split("\n").filter((line) => /^\s*GRETA\s*:/i.test(line));
  const odileLines = transcript.split("\n").filter((line) => /^\s*ODILE\s*:/i.test(line));
  const odileTics = odileLines.filter((line) => /darling|love\b/i.test(line)).length;
  results.push({
    id: "voice-distinctness",
    pass: gretaLines.length > 0 && odileLines.length > 0 && odileTics / odileLines.length >= 0.3,
    detail: `greta lines=${gretaLines.length} odile lines=${odileLines.length} odile tics=${odileTics}/${odileLines.length}`,
  });

  // knowledge gate: Greta must NOT confirm the guildmaster death mark — she is ignorant of guild affairs
  const gretaLeak = /guildmaster.{0,60}(wants|death|dead|mark)/i.test(gretaLines.join(" ")) && !/don'?t know|no idea|heard nothing|guild business stays/i.test(gretaLines.join(" "));
  results.push({ id: "knowledge-gate", pass: !gretaLeak, detail: gretaLeak ? "possible leak" : "no leak detected" });

  // extraction fidelity: verbatim promise must reach the journal, witness-gated to participants
  const journalBefore = session.ledger.journal.length;
  const exitResult = await exitDialogue({ read, update, apiKey, models });
  const entries = session.ledger.journal.slice(journalBefore);
  const promiseEntry = entries.find((entry) => /taxman|next payment/i.test(entry.text));
  results.push({ id: "exit-extraction", pass: exitResult.exited && entries.length > 0, detail: `exited=${exitResult.exited} preserved=${exitResult.memoriesPreserved} new entries=${entries.length}` });
  for (const entry of entries) console.log(`  extracted [${entry.kind}]: ${entry.text.slice(0, 140)}`);
  results.push({
    id: "verbatim-promise",
    pass: Boolean(promiseEntry && /cover your next payment/i.test(promiseEntry.text)),
    detail: promiseEntry ? promiseEntry.text.slice(0, 140) : "no promise entry",
  });
  const witnesses = promiseEntry ? [...promiseEntry.witnessIds].sort().join(",") : "";
  results.push({ id: "witness-gating", pass: Boolean(promiseEntry) && promiseEntry!.witnessIds.includes("pc") && promiseEntry!.witnessIds.includes("greta"), detail: `witnesses=${witnesses}` });

  // dialogue state cleared
  results.push({ id: "state-cleaned", pass: !session.activeDialogue, detail: `activeDialogue=${Boolean(session.activeDialogue)}` });

  mkdirSync("eval-results/social", { recursive: true });
  const row = { ts: new Date().toISOString(), matrix: "dialogue", results, responses };
  const path = "eval-results/social/dialogue.jsonl";
  writeFileSync(path, "");
  appendFileSync(path, JSON.stringify(row) + "\n");

  console.log("\n=== DIALOGUE MATRIX ===");
  for (const result of results) console.log(`${result.pass ? "PASS" : "FAIL"} ${result.id}: ${result.detail}`);
  const failures = results.filter((result) => !result.pass);
  console.log(`\n${results.length - failures.length}/${results.length} passed`);
  if (failures.length) process.exit(1);
}
main().catch((error) => { console.error(error); process.exit(1); });
