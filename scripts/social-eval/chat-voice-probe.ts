// does the persona voice actually differentiate GM chat replies?
import { GoogleGenAI } from "@google/genai";
import { narratorChatBlock } from "../../src/lib/narrator";
import { DEFAULT_NARRATORS } from "../../src/lib/narrator";

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const question = "Do you think betraying Mara is a good idea right now?";
  for (const id of ["narrator-wit", "narrator-hangman", "narrator-confidant"]) {
    const persona = DEFAULT_NARRATORS.find((p) => p.id === id)!;
    const prompt = [
      narratorChatBlock(persona, []),
      "Use the campaign record to answer without inventing events, advancing the story, or deciding player actions.",
      "## Campaign context\nWorld: a gritty harbor city. Player: Rook, a smuggler. Mara is a pawnbroker who trusts Rook and owes him a favor.",
      `Reply as ${persona.name} — in the voice described above, not a neutral assistant voice.`,
      "## Current out-of-character question\n" + JSON.stringify(question),
    ].join("\n\n");
    const response = await ai.models.generateContent({ model: "gemini-helium", contents: prompt });
    console.log(`--- ${persona.name} ---`);
    console.log((response.text ?? "").trim().slice(0, 350));
    console.log();
  }
}
void main();
