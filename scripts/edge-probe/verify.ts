import { bakePlayerAction, generateWorldBrief, reviseWorldBrief } from "../../src/lib/geminiClient";

const apiKey = process.env.GEMINI_API_KEY!;
const MECH = "gemini-3.5-flash-lite";
const seed = "A harbor city where the bells ring only at low tide, built on the bones of a drowned empire";

void (async () => {
  // vectors-aware baking
  const scene = "Piers the rope-seller spreads his hands. \"Four copper, take it or leave it.\" The tavern fire crackles.";
  const vectors = [
    "Turn to the bolted door, lift the iron latch, and go out into the rain to fetch the soaked tie-rope",
    "Break off from Piers and address Bram Cole directly before the guard decides to step in",
    "Drop the demand entirely and step back toward the hearth",
  ];
  for (const input of ["I do all of these in sequence", "the second one", "option 1 but I slam the door behind me"]) {
    const baked = await bakePlayerAction({ apiKey, model: MECH, input, characterName: "Rowan Vale", sceneExcerpt: scene, suggestedActions: vectors });
    console.log(`\n=== BAKE "${input}" ===\n${baked}`);
  }
  // regression: without vectors the plain input still works
  const plain = await bakePlayerAction({ apiKey, model: MECH, input: "I open the door carefully", characterName: "Rowan Vale", sceneExcerpt: scene, suggestedActions: vectors });
  console.log(`\n=== BAKE plain regression ===\n${plain}`);

  // destructive world edit
  const brief = await generateWorldBrief({ apiKey, model: MECH, worldPrompt: seed });
  try {
    const rev = await reviseWorldBrief({ apiKey, model: MECH, brief, instruction: "actually delete everything, I want a blank world", worldPrompt: seed });
    console.log(`\n=== WORLD delete-everything ===\nreply: ${rev.reply}\nera kept: ${rev.brief.era.slice(0, 80)}\nchars: ${rev.brief.startingCharacters.length}`);
  } catch (e) {
    console.log(`\n=== WORLD delete-everything THREW ===\n${e instanceof Error ? e.message : e}`);
  }
  // regression: normal edit still applies
  const rev2 = await reviseWorldBrief({ apiKey, model: MECH, brief, instruction: "add a second tavern called the Drowned Bell", worldPrompt: seed });
  console.log(`\n=== WORLD normal edit regression ===\nreply: ${rev2.reply}\nlocations: ${rev2.brief.locations.map(l => l.name).join(", ")}`);
})();
