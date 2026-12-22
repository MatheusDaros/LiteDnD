import { bakePlayerAction } from "../../src/lib/geminiClient";
const apiKey = process.env.GEMINI_API_KEY!;
const vectors = [
  "Turn to the bolted door, lift the iron latch, and go out into the rain to fetch the soaked tie-rope",
  "Break off from Piers and address Bram Cole directly before the guard decides to step in",
];
const scene = "Piers the rope-seller spreads his hands. \"Four copper, take it or leave it.\"";
void (async () => {
  for (const input of ["I open the door carefully", "I do all of these in sequence"]) {
    const baked = await bakePlayerAction({ apiKey, model: "gemini-3.5-flash-lite", input, characterName: "Rowan Vale", sceneExcerpt: scene, suggestedActions: vectors });
    console.log(`\n=== "${input}" ===\n${baked}`);
  }
})();
