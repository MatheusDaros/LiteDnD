import { bakePlayerAction } from "../../src/lib/geminiClient";

const apiKey = process.env.GEMINI_API_KEY!;
const cases = [
  {
    label: "user's exact example",
    input: "this moron is trying to fool me. I want to punch him in the face. I tell him to fuck off",
    scene: "The merchant Bennick spreads his hands, all innocence. \"Caveat emptor, friend. The sigil was genuine when I sold it.\"",
  },
  {
    label: "clean action passthrough",
    input: "I open the door carefully and peek inside",
    scene: "The door to the tower study is slightly ajar, lamplight flickering beyond.",
  },
  {
    label: "terse dialogue intent",
    input: "ask her about the necklace",
    scene: "Maren Bell pours the wine without meeting your eyes, the silver necklace at her throat glinting.",
  },
  {
    label: "pure OOC",
    input: "wait, what do I know about this god again?",
    scene: "The priest intones the litany of the Hollow Saint.",
  },
];

void (async () => {
for (const test of cases) {
  const baked = await bakePlayerAction({
    apiKey, model: "gemini-3.5-flash-lite",
    input: test.input, characterName: "Rook", sceneExcerpt: test.scene,
  });
  console.log(`\n=== ${test.label} ===\nIN:  ${test.input}\nOUT: ${baked}`);
}

})();
