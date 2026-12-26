/* Writes an importable save whose opening scene has someone to talk to, for trying a conversation that turns violent in the browser.
   Usage: NEXT_PUBLIC_LOCAL_LLM_URL=http://127.0.0.1:8080/v1 npx tsx scripts/local-llm/conversation-save.ts */
import { mkdirSync, writeFileSync } from "node:fs";
import { LOCAL_LLM_URL } from "../../src/lib/localLlm";
import { createHeadlessCampaign, openHeadlessCampaign } from "../headless-engine/driver";

if (!LOCAL_LLM_URL) throw new Error("NEXT_PUBLIC_LOCAL_LLM_URL required");

async function main() {
  const context = await createHeadlessCampaign({
    apiKey: "local", difficulty: "normal", title: "Violent conversation",
    worldPrompt: "A quiet smugglers' harbor. No magic. The story opens calmly in a customs shed past midnight, where Dockmaster Orsin, a burly man, sits by the stove with the harbor ledger on his knees. Nobody else is there.",
    characterPrompt: "Rook, a burglar with a dagger, who came to ask about the ledger.",
  });
  await openHeadlessCampaign(context);
  mkdirSync("scripts/local-llm/results", { recursive: true });
  writeFileSync("scripts/local-llm/results/conversation-save.json", JSON.stringify({ format: "litednd", version: 1, session: context.read(), images: {}, audio: {} }));
  const { characterFacts, activeMessages } = context.read();
  console.log(characterFacts.map(({ name, presentInScene }) => ({ name, presentInScene })), activeMessages.at(-1)?.prose, activeMessages.at(-1)?.danger);
}
void main();
