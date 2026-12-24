// Player agent: adapts scripted training intent to the live scene before typing it.
// Fixed scripts teleport past cliffhangers and produce incoherent fiction; the
// agent reads the current scene and writes what a real player would type to pursue
// the same intent within it. Cheap flash-lite call per turn; falls back to the raw
// scripted action on any failure.
import { GoogleGenAI } from '@google/genai';

let ai = process.env.GEMINI_API_KEY ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }) : null;

export function playerAgentActive() { return Boolean(ai); }
export function initPlayerAgent(apiKey) {
  if (!ai && apiKey) ai = new GoogleGenAI({ apiKey });
  return Boolean(ai);
}

export async function adaptAction({ intent, sceneExcerpt, characterName }) {
  if (!ai || !sceneExcerpt) return intent;
  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        'You are playing a tabletop RPG as ' + characterName + '. You write what the player types next — first person, one or two sentences, in the simple direct style of a player, no narration flourish.',
        'Your current training goal: ' + intent,
        'The scene right now: ' + sceneExcerpt,
        'Write the action you type next. It pursues the training goal but honestly engages the live scene first: if someone asked you something or danger is immediate, respond to that as part of the action. If the scene makes the goal impossible right now, do what a real player would do to get back on track toward it.',
      ].join('\n\n'),
      config: { maxOutputTokens: 120, temperature: 0.7 },
    });
    const text = (response.text ?? '').trim().replace(/^["']|["']$/g, '');
    return text.length > 3 && text.length < 400 ? text : intent;
  } catch {
    return intent;
  }
}
