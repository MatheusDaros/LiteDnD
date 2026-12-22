import { generateWorldBrief, reviseWorldBrief, renderWorldBrief } from "../../src/lib/geminiClient";

void (async () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const worldPrompt = "A harbor city where the bells ring only at low tide";
  const brief = await generateWorldBrief({ apiKey, model: "gemini-helium", worldPrompt });
  console.log("=== GENERATED BRIEF ===");
  console.log(JSON.stringify(brief, null, 2));
  console.log("\n=== RENDERED CANONICAL TEXT ===");
  console.log(renderWorldBrief(brief));
  const revised = await reviseWorldBrief({
    apiKey, model: "gemini-helium", brief, worldPrompt,
    instruction: "Introduce steampunk machinery and make some more starting characters",
    previousInstructions: [],
  });
  console.log("\n=== REVISION REPLY ===");
  console.log(revised.reply);
  console.log("\n=== REVISED: chars", revised.brief.startingCharacters.length, "era:", revised.brief.era);
  console.log(revised.brief.startingCharacters.map((c) => c.name + " — " + c.summary).join("\n"));
})();
