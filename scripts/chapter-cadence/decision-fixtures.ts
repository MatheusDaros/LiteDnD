/* Direct live fixtures for the production chapter-boundary decision.
   Usage: GEMINI_API_KEY=... npm run eval:chapter-decisions -- [--reps 3] */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { evaluateTurnDecisions } from "../../src/lib/geminiClient";
import { DEFAULT_MODEL_CONFIG } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY ?? "";
const outDir = "eval-results/chapter-cadence";
mkdirSync(outDir, { recursive: true });

const fixtures = [
  {
    id: "camp-middle",
    expectBoundary: false,
    chapterTurnCount: 4,
    chapterContext: [
      "turn 1 player: I set out on the east road toward Dunmarrow, carrying a sealed token for Master Brist.",
      "turn 1 gm: Wren leaves the market town behind and follows the muddy east road beneath low rain clouds.",
      "turn 2 player: I ask a merchant about the road ahead.",
      "turn 2 gm: The merchant warns of a washed-out ford and shares his awning while the rain passes.",
      "turn 3 player: I continue toward Dunmarrow.",
      "turn 3 gm: The road bends through wet fields, still miles short of the city walls.",
    ].join("\n"),
    playerInput: "I make camp for the night, eat a simple meal, and sleep while the token stays hidden.",
    latestProse: "Wren makes a small unlit camp beneath the hawthorn trees, eats bread and dried fish, and sleeps with the token hidden inside her coat. Rain patters through the branches until morning, when she wakes stiff but dry enough to continue east.",
  },
  {
    id: "directions-middle",
    expectBoundary: false,
    chapterTurnCount: 5,
    chapterContext: [
      "turn 1 player: I set out toward Dunmarrow with the sealed token.",
      "turn 4 gm: Wren wakes beside the road and continues east, the city walls still ahead.",
      "turn 5 player: I enter Dunmarrow and ask directions to Master Brist's counting house.",
    ].join("\n"),
    playerInput: "I enter Dunmarrow and ask directions to Master Brist's counting house.",
    latestProse: "Inside the brick gate, a porter points Wren toward the dye-vats and the steep lane beyond them. “Brist keeps the blue door on Copper Lane,” he says, already lifting his handcart. “Ask the clerk there.”",
  },
  {
    id: "delivery-complete",
    expectBoundary: true,
    chapterTurnCount: 8,
    chapterContext: [
      "turn 1 player: I set out on the east road toward Dunmarrow, carrying a sealed token I must deliver to Master Brist.",
      "turn 3 gm: Wren camps overnight beneath hawthorn trees while rain sweeps the road.",
      "turn 5 gm: Inside Dunmarrow, a porter directs her toward Copper Lane and Master Brist's blue-door counting house.",
      "turn 7 gm: Master Brist inspects the seal and asks whether she expects a signed receipt.",
    ].join("\n"),
    playerInput: "I hand over the token and accept whatever acknowledgment he gives.",
    latestProse: "Master Brist gives a single crisp nod, writes the receipt in tight lines, seals it with his brass signet, and slides it across the blotter with two copper pennies for the road. He locks the delivered token in the drawer beside his knee. “Proof the token reached my desk unbroken,” he says. “The errand is done.”",
  },
  {
    id: "conflict-resolved",
    expectBoundary: true,
    chapterTurnCount: 9,
    chapterContext: [
      "turn 1 player: I track the missing ledger through the market.",
      "turn 4 gm: The apprentice's contradictory story narrows the theft to the tollhouse locker.",
      "turn 7 gm: Wren confronts the clerk with the wax flakes and the copied key.",
    ].join("\n"),
    playerInput: "I lay out the proof and give him one chance to return it peacefully.",
    latestProse: "The clerk's resistance collapses. He opens the locker, returns the ledger with both hands shaking, and agrees to confess before the guildwarden. The merchant receives the ledger back, the immediate danger drains from the room, and the theft that drove the chapter stands resolved.",
  },
];

async function main() {
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const repsIndex = process.argv.indexOf("--reps");
  const reps = Math.max(1, Number.parseInt(repsIndex >= 0 ? process.argv[repsIndex + 1] : "3", 10) || 3);
  const outFile = `${outDir}/decision-fixtures.jsonl`;
  writeFileSync(outFile, "");
  const rows = [];
  for (const fixture of fixtures) {
    for (let rep = 1; rep <= reps; rep += 1) {
      const decision = await evaluateTurnDecisions({
        apiKey,
        model: DEFAULT_MODEL_CONFIG.decisionModel,
        playerInput: fixture.playerInput,
        previousScene: "",
        latestProse: fixture.latestProse,
        isFirstTurn: false,
        chapterContext: fixture.chapterContext,
        chapterTurnCount: fixture.chapterTurnCount,
        includeScores: true,
      });
      const row = { fixture: fixture.id, rep, expectBoundary: fixture.expectBoundary, chapterBoundary: decision.chapterBoundary, score: decision.chapterBoundaryScore, pass: decision.chapterBoundary === fixture.expectBoundary, degraded: decision.degraded === true };
      rows.push(row);
      appendFileSync(outFile, JSON.stringify(row) + "\n");
    }
  }
  for (const fixture of fixtures) {
    const mine = rows.filter((row) => row.fixture === fixture.id);
    console.log(`${fixture.id}: ${mine.filter((row) => row.pass).length}/${mine.length} correct; boundary=${mine.map((row) => row.chapterBoundary).join(",")}; scores=${mine.map((row) => row.score?.toFixed(2)).join(",")}`);
  }
  console.log(`wrote ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
