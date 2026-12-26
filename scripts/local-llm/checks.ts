/* Plays the danger checks once through the production turn path and prints what happened.
   Usage: NEXT_PUBLIC_LOCAL_LLM_URL=http://127.0.0.1:8080/v1 npx tsx scripts/local-llm/checks.ts [turn|chase|knockout|death] */
import { mkdirSync, writeFileSync } from "node:fs";
import { LOCAL_LLM_URL } from "../../src/lib/localLlm";
import { createHeadlessCampaign, openHeadlessCampaign, playHeadlessTurn, type HeadlessTurnOptions } from "../headless-engine/driver";

if (!LOCAL_LLM_URL) throw new Error("NEXT_PUBLIC_LOCAL_LLM_URL required");

type Turn = [input: string, options?: HeadlessTurnOptions];
const checks: Record<string, { world: string; character: string; difficulty: "normal" | "hard"; turns: Turn[] }> = {
  turn: { world: "A small foggy harbor town with one watchtower, narrow docks, and a smuggling problem.", character: "Nadia Vale, a cautious dock investigator carrying a lantern, a worn club, and three silver coins.", difficulty: "normal",
    turns: [["I inspect the nearest moored boat for signs of recent smuggling."]] },
  chase: { world: "A gritty harbor city of smugglers and watchmen. No magic. The story opens in the market as a young thief with a knife snatches the player character's purse and bolts.", character: "Rook, a burglar with a dagger and a coil of rope.", difficulty: "normal",
    turns: [["I chase the thief through the market until I have him cornered", { forceOutcome: "success" }]] },
  knockout: { world: "A brutal fishing port. No magic. The story opens in a tavern brawl already under way: three dockhands with clubs surround the player character and want him beaten unconscious, not dead.", character: "Tomas Reed, a frail unarmed clerk, already dazed from a blow to the head.", difficulty: "hard",
    turns: [["I drop my guard and charge headfirst at the biggest one", { forceOutcome: "failure" }], ["I stay on my feet and swing at him again with my eyes closed", { forceOutcome: "failure" }]] },
  death: { world: "A grim mountain war. No magic, no healing. The story opens at a bridge held by forty enemy pikemen and archers who take no prisoners.", character: "Ansel Crow, a wounded deserter with a broken sword, no armor, and an arrow already in his side.", difficulty: "hard",
    turns: [["I walk alone into the middle of the pikes with my arms open", { forceOutcome: "failure" }], ["I pull the nearest pike into my own chest", { forceOutcome: "failure" }]] },
};

async function run(name: string) {
  const { world, character, difficulty, turns } = checks[name];
  const seconds = async <T>(work: () => Promise<T>): Promise<[T, number]> => { const start = Date.now(); const result = await work(); return [result, (Date.now() - start) / 1000]; };
  const [context, setup] = await seconds(() => createHeadlessCampaign({ apiKey: "local", worldPrompt: world, characterPrompt: character, difficulty, title: name }));
  const facts: string[] = [];
  const onFactsError = (kind: string) => facts.push(kind);
  const [, opening] = await seconds(() => openHeadlessCampaign(context, { onFactsError }));
  const last = () => context.read().activeMessages.findLast(({ role }) => role === "gm");
  const log: unknown[] = [{ setup, opening, prose: last()?.prose, danger: last()?.danger, facts: [...facts] }];
  for (const [input, options] of turns) {
    facts.length = 0;
    let firstProse = 0;
    const start = Date.now();
    const play = (outcome: HeadlessTurnOptions) => playHeadlessTurn(context, input, { ...outcome, onFactsError, onProse: (prose) => { if (prose && !firstProse) firstProse = (Date.now() - start) / 1000; } });
    try {
      const [record, total] = await seconds(() => play(options ?? {}));
      log.push({ input, baked: record.bakedInput, total, firstProse, outcome: record.dice?.roll.outcome,
        mayLeadTo: record.dice && Object.fromEntries(Object.entries(record.dice.plan.outcomes).map(([tier, { mayLeadTo }]) => [tier, mayLeadTo ?? null])),
        prose: last()?.prose, danger: last()?.danger, facts: [...facts], warnings: record.warnings, rejections: last()?.memoryRejections, chapterProposed: Boolean(context.read().pendingCompression) });
    } catch (error) {
      log.push({ input, error: String(error) });
      break;
    }
  }
  mkdirSync("scripts/local-llm/results", { recursive: true });
  writeFileSync(`scripts/local-llm/results/${name}.json`, JSON.stringify({ log, session: context.read() }, null, 2));
  console.log(`== ${name}\n${JSON.stringify(log, null, 1)}`);
}

async function main() {
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(checks)) await run(name);
}
void main();
