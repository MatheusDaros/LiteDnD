import { buildDialogueContext } from "../../src/lib/prompts";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";
const session = { ...benchmarkSession("small"), playerProperties: { gender: "Male", name: "Rook" } };
const ctx = buildDialogueContext(session, "I refuse", { participantIds: session.characterFacts.filter((c) => !c.isPlayer).slice(0, 1).map((c) => c.id) });
const playerSection = ctx.split("## Player character")[1]?.split("##")[0] ?? "(missing)";
console.log(playerSection.slice(0, 300));
