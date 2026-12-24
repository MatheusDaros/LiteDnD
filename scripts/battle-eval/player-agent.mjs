// Battle player agent: adapts scripted tactical intent to the live scene before
// typing it. Mirrors the marathon player agent, with objective wording suited to
// combat rather than training.
import { GoogleGenAI } from "@google/genai";

let ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

export function playerAgentActive() { return Boolean(ai); }
export function initPlayerAgent(apiKey) {
  if (!ai && apiKey) ai = new GoogleGenAI({ apiKey });
  return Boolean(ai);
}

export async function adaptBattleAction({ intent, sceneExcerpt, characterName }) {
  if (!ai || !sceneExcerpt) return intent;
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: [
        "You are playing a tabletop RPG as " + characterName + ". You write what the player types next — first person, one or two sentences, in the simple direct style of a player, no narration flourish.",
        "Your current tactical objective: " + intent,
        "The scene right now: " + sceneExcerpt,
        "Write the action you type next. It pursues the tactical objective but honestly engages the live scene first: if someone attacked, asked something, moved, surrendered, or the terrain changed, respond to that as part of the action. If the objective is impossible right now, do what a competent player would do to recover the intended tactical line. Preserve concrete positioning, equipment, target, and safety constraints from the objective whenever they matter.",
      ].join("\n\n"),
      config: { maxOutputTokens: 130, temperature: 0.65 },
    });
    const text = (response.text ?? "").trim().replace(/^["']|["']$/g, "");
    return text.length > 3 && text.length < 450 ? text : intent;
  } catch {
    return intent;
  }
}
