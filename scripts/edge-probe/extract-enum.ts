import { extractLedgerUpdate } from "../../src/lib/geminiClient";
import { benchmarkSession } from "../../scripts/model-eval/fixtures";
const apiKey = process.env.GEMINI_API_KEY!;
void (async () => {
  const session = benchmarkSession("small");
  const latestGmRaw = `<gm_tick>\nOutcome: the exchange completes.\n</gm_tick>\nBrother Vane presses the blue copper token into your palm and steps back into the rain. "Tell no one," he murmurs, and then he is gone through the archway.`;
  const patch = await extractLedgerUpdate({
    apiKey, model: "gemini-3.5-flash-lite",
    session, latestGmRaw, playerInput: "I take the token",
  });
  console.log(JSON.stringify(patch, null, 1).slice(0, 1500));
})().catch((e) => { console.error("PROBE FAILED:", e.message ?? e); process.exit(1); });
