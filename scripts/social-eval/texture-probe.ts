// texture probe: do personas actually steer the prose measurably?
// the same scene is narrated under three personas (Blade=terse, Poet=lush, Chronicler=balanced)
// and the outputs must diverge in the predicted directions: blade shortest, poet longest,
// poet highest sensory density, blade highest sentence-curtness. this is the battery that
// catches a persona layer that is wired but inert — texture that never reaches the prose.
import { GoogleGenAI } from "@google/genai";
import { DEFAULT_NARRATORS, narratorTextureBlock } from "../../src/lib/narrator";

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const scenario = [
    "You are the narrator of a tabletop RPG. Write 2-4 paragraphs narrating what happens next. Use second person.",
    "Scene: Rook the smuggler pushes open the door of the pawnshop at dusk. Inside, Mara the pawnbroker is counting coins behind the counter. Rain has just started outside.",
    "Player input: I walk in and ask her about the debt.",
  ].join("\n\n");

  const personas = ["narrator-blade", "narrator-poet", "narrator-chronicler"].map((id) => DEFAULT_NARRATORS.find((p) => p.id === id)!);
  const results: Record<string, { words: number; sentences: number; avgSentence: number; sensory: number; text: string }> = {};

  for (const persona of personas) {
    const block = narratorTextureBlock(persona, []);
    const response = await ai.models.generateContent({
      model: "gemini-helium",
      contents: `${block}\n\n${scenario}`,
    });
    const text = (response.text ?? "").trim();
    const words = text.split(/\s+/).length;
    const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 3).length;
    const sensoryWords = (text.match(/\b(rain|light|shadow|smell|sound|glint|dark|cold|warm|glow|damp|flicker|scent|whisper|gleam|mist|dim)\w*\b/gi) ?? []).length;
    results[persona.id] = { words, sentences, avgSentence: Math.round(words / Math.max(1, sentences)), sensory: sensoryWords, text };
    console.log(`--- ${persona.name} ---`);
    console.log(`words=${words} avgSentenceLen=${results[persona.id].avgSentence} sensoryHits=${sensoryWords}`);
    console.log(text.slice(0, 220).replace(/\n+/g, " ") + "…\n");
  }

  const blade = results["narrator-blade"];
  const poet = results["narrator-poet"];
  const failures: string[] = [];
  if (blade.words >= poet.words) failures.push(`blade(${blade.words}w) should be shorter than poet(${poet.words}w)`);
  if (blade.avgSentence >= poet.avgSentence) failures.push(`blade sentences (${blade.avgSentence}w) should be shorter than poet (${poet.avgSentence}w)`);
  if (poet.sensory <= blade.sensory) failures.push(`poet sensory density (${poet.sensory}) should exceed blade (${blade.sensory})`);

  if (failures.length) {
    console.log("TEXTURE PROBE FAIL:");
    for (const failure of failures) console.log(" - " + failure);
    process.exit(1);
  }
  console.log("TEXTURE PROBE PASS: personas measurably steer the prose in predicted directions");
}

void main();
