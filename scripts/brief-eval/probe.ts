// Live assertions for world-brief generation and revision: generated briefs must
// satisfy the canonical shape, and a coherent revision instruction must preserve
// the world's spine while applying the requested additions.
import { generateWorldBrief, reviseWorldBrief, renderWorldBrief } from "../../src/lib/geminiClient";
import type { WorldBrief, WorldBriefEntity } from "../../src/lib/types";

const RUNS = 3;

function briefProblems(brief: WorldBrief): string[] {
  const problems: string[] = [];
  if (!brief.era.trim() || !brief.history.trim() || !brief.currency.trim()) problems.push("missing era/history/currency spine");
  if (brief.facets.length < 4) problems.push(`only ${brief.facets.length} facets`);
  if (brief.locations.length < 3) problems.push(`only ${brief.locations.length} locations`);
  if (brief.startingCharacters.length < 2) problems.push(`only ${brief.startingCharacters.length} starting characters`);
  if (brief.publicFigures.length < 2) problems.push(`only ${brief.publicFigures.length} public figures`);
  if (brief.factions.length < 2) problems.push(`only ${brief.factions.length} factions`);
  const sections: Array<[string, readonly WorldBriefEntity[]]> = [
    ["facets", brief.facets], ["locations", brief.locations], ["startingCharacters", brief.startingCharacters],
    ["publicFigures", brief.publicFigures], ["factions", brief.factions],
  ];
  for (const [section, entries] of sections) {
    if (entries.some((entry) => !entry.name.trim() || !entry.summary.trim())) problems.push(`${section} contains blank entity fields`);
  }
  return problems;
}

async function runRound(round: number): Promise<string[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY required");
  const worldPrompt = "A harbor city where the bells ring only at low tide";
  const brief = await generateWorldBrief({ apiKey, model: "gemini-helium", worldPrompt });
  const problems = briefProblems(brief);
  const revised = await reviseWorldBrief({
    apiKey, model: "gemini-helium", brief, worldPrompt,
    instruction: "Introduce steampunk machinery and make some more starting characters",
    previousInstructions: [],
  });
  problems.push(...briefProblems(revised.brief).map((problem) => `revised brief: ${problem}`));
  const revisedText = renderWorldBrief(revised.brief);
  if (!revised.reply.trim()) problems.push("revision reply is blank");
  if (revised.brief.startingCharacters.length <= brief.startingCharacters.length) {
    problems.push(`starting character count did not increase (${brief.startingCharacters.length} -> ${revised.brief.startingCharacters.length})`);
  }
  if (!/steampunk|machinery|gear|steam/i.test(revisedText)) problems.push("revision text does not establish steampunk machinery");

  console.log(`round ${round}: baseline chars=${brief.startingCharacters.length}, revised chars=${revised.brief.startingCharacters.length}, reply=${revised.reply}`);
  console.log(`round ${round}: revised era=${revised.brief.era}`);
  return problems;
}

void (async () => {
  let passingRounds = 0;
  const failures: string[] = [];
  for (let round = 1; round <= RUNS; round += 1) {
    const problems = await runRound(round);
    if (!problems.length) passingRounds += 1;
    else failures.push(`round ${round}: ${problems.join("; ")}`);
  }
  if (passingRounds < 2) {
    console.error(`PROBE FAIL: world-brief assertions held in ${passingRounds}/${RUNS} rounds`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exit(1);
  }
  console.log(`PROBE PASS: world-brief assertions held in ${passingRounds}/${RUNS} rounds`);
})().catch((error) => { console.error(error); process.exit(1); });
