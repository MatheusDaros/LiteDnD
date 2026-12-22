// one-shot asset generation: builtin narrator portraits shipped as static files.
// rerun only when the cast or their visual design changes — output is committed.
import { GoogleGenAI } from "@google/genai";
import { writeFileSync } from "node:fs";

const subjects: Record<string, string> = {
  "narrator-chronicler": "A composed middle-aged storyteller in a travel-worn coat, quill behind one ear, calm knowing eyes, warm candlelit study tones",
  "narrator-wit": "A sharp-featured young raconteur with a crooked grin and raised eyebrow, theatrical flair, bright tavern tones",
  "narrator-poet": "A serene lyrical figure with flowing garments and distant eyes, soft luminous misty tones, painterly and dreamlike",
  "narrator-blade": "A scarred terse pulp narrator in a high-collared coat, hard shadows, ink-black and steel tones, noir energy",
  "narrator-hangman": "A gaunt grave figure in dark plain cloth, hollow watchful eyes, desaturated cold grey tones, solemn and heavy",
  "narrator-confidant": "A warm gentle figure with soft eyes and an inviting half-smile, knitted shawl, golden hearthlight tones",
};

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  for (const [id, visualAnchor] of Object.entries(subjects)) {
    console.log(`generating ${id}…`);
    const interaction = await ai.interactions.create({
      api_version: "v1beta",
      model: "gemini-nano-banana-3",
      store: false,
      input: [{ type: "text", text: "Create a single character reference portrait for a tabletop story. Show only the described subject, head and shoulders, in neutral light on a simple background. Do not add labels, other subjects, or text. Character and context: " + JSON.stringify({ name: id, visualAnchor }) }],
    });
    const image = interaction.output_image;
    if (!image?.data) throw new Error(`no image for ${id}`);
    writeFileSync(`public/narrators/${id}.png`, Buffer.from(image.data, "base64"));
    console.log(`saved public/narrators/${id}.png`);
  }
}
void main();
