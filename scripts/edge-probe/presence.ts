import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";
const apiKey = process.env.GEMINI_API_KEY!;
void (async () => {
  const session = benchmarkSession("small");
  const latestGmRaw = `<gm_tick>\nOutcome: Vane answers.\n</gm_tick>\n"Not here," Brother Vane breathes, glancing at the door. He turns the ale in his hand without drinking. "The token you carry — I know who minted it. Ask your questions quickly."`;
  const patch = await extractLedgerUpdate({
    apiKey, model: "gemini-3.5-flash-lite",
    session, latestGmRaw, playerInput: "Who minted it?",
  });
  const vane = patch.characters?.find((c) => /vane/i.test(c.id) || /vane/i.test(c.name ?? ""));
  console.log("Vane patch:", JSON.stringify(vane ?? null));
})().catch((e) => { console.error("PROBE FAILED:", e.message ?? e); process.exit(1); });
