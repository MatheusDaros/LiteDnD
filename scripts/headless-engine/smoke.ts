// Minimal live smoke for the headless exact-turn-pipeline driver.
// Usage: GEMINI_API_KEY=... npx tsx scripts/headless-engine/smoke.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createHeadlessCampaign,
  openHeadlessCampaign,
  playHeadlessTurn,
  headlessCostUsd,
  sessionCostUsd,
  settleHeadlessCampaign,
} from "./driver";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");
const geminiApiKey: string = apiKey;

async function main() {
  const context = await createHeadlessCampaign({
    apiKey: geminiApiKey,
    worldPrompt: "A small foggy harbor town with one watchtower, narrow docks, and a smuggling problem.",
    characterPrompt: "Nadia Vale, a cautious dock investigator carrying a lantern, a worn club, and three silver coins.",
    difficulty: "normal",
    title: "Headless smoke",
  });
  await openHeadlessCampaign(context);
  const records = [];
  for (const input of [
    "I inspect the nearest moored boat for signs of recent smuggling.",
    "I carefully open any unlocked crate and take one clearly marked contraband item as evidence.",
  ]) {
    records.push(await playHeadlessTurn(context, input));
  }
  await settleHeadlessCampaign();
  const session = context.read();
  const outDir = join("scripts/headless-engine/results", `${new Date().toISOString().replace(/[:.]/g, "-")}-smoke`);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "final-state.json"), JSON.stringify(session, null, 2));
  writeFileSync(join(outDir, "turns.json"), JSON.stringify(records, null, 2));
  console.log(JSON.stringify({
    turns: session.turnCount,
    messages: session.activeMessages.length,
    diceChecks: records.filter((record) => record.dice).length,
    costUsd: headlessCostUsd(context),
    sessionCostUsd: sessionCostUsd(session),
    outDir,
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
