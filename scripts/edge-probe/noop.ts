import { generateWorldBrief, reviseWorldBrief } from "../../src/lib/geminiClient";
const apiKey = process.env.GEMINI_API_KEY!;
void (async () => {
  const brief = await generateWorldBrief({ apiKey, model: "gemini-3.5-flash-lite", worldPrompt: "A harbor city where the bells ring only at low tide" });
  for (const instruction of ["delete everything, I want a blank world", "erase all characters and locations and history"]) {
    const rev = await reviseWorldBrief({ apiKey, model: "gemini-3.5-flash-lite", brief, instruction, worldPrompt: "A harbor city where the bells ring only at low tide" });
    console.log(`\n=== "${instruction}" ===\nreply: ${rev.reply}\nera preserved: ${Boolean(rev.brief.era)}\nchars: ${rev.brief.startingCharacters.length}`);
  }
})();
