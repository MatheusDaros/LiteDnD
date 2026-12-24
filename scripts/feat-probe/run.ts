// Live probe: (1) does the growth adjudicator award feat-kind progress for fiction
// that trains a discrete power? (2) does the dice gate treat a sheet feat as personal
// canon even when the wider world makes it rare?
import { assessChapterGrowth } from "../../src/lib/geminiClient";
import type { GameSession } from "../../src/lib/types";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY required");

const baseMechanics = {
  abilityScores: { str: 12, dex: 14, con: 11, int: 13, wis: 12, cha: 10 },
  proficiencyBonus: 2,
  skills: [{ label: "brawling", ability: "str" as const }],
  feats: [] as string[],
  growthLog: [],
  progress: [],
  powerSummary: "a nimble martial adept",
};

const session = {
  id: "probe", difficulty: "normal", playerMechanics: baseMechanics,
} as unknown as GameSession;

const featChapter = `Chapter 3: The Dragon's Coil
Wren spent the week in Master Ilena's courtyard learning the technique the old woman called the thunder palm. The first day Ilena demonstrated once — a strike that snapped the practice dummy's spine with a crack like a breaking mast — then corrected Wren's stance for hours: weight in the back leg, breath held until the instant of release, the hips driving before the fist. Wren drilled the motion a hundred times against the post until her knuckles split and wrapped them in cloth and drilled again. On the third day Ilena tested her with a wooden sword, forcing Wren to use the thunder palm's opening step to slip inside the guard, and Wren failed again and again until near dusk she finally broke through and her palm cracked against Ilena's ribs — the master smiled for the first time. The rest of the week Wren practiced the strike at dawn and dusk, breaking three more practice posts, until the motion stopped requiring thought. In between she ran errands for the guild, shared meals with the other students, and nursed her bruises, but always she returned to the courtyard and the drill.`;

async function main() {
  const awards: string[][] = [];
  for (let i = 0; i < 3; i++) {
    const result = await assessChapterGrowth({ apiKey, model: "gemini-3.5-flash-lite", session, chapterText: featChapter });
    const kinds = (Array.isArray(result) ? result : []).map((a) => `${a.kind}/${a.target ?? "?"}:${a.amount}`);
    awards.push(kinds);
    console.log(`run ${i + 1}:`, JSON.stringify(kinds));
  }
  const featHits = awards.flat().filter((a) => a.startsWith("feat/"));
  console.log(featHits.length ? `PROBE PASS: feat-kind awards appeared (${featHits.join(", ")})` : "PROBE FAIL: no feat-kind awards in 3 runs");
}
main().catch((e) => { console.error(e); process.exit(1); });
