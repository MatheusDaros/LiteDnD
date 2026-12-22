// one-shot asset generation: builtin narrator portraits shipped as static files.
// rerun only when the cast or their visual design changes — output is committed.
import { GoogleGenAI } from "@google/genai";
import { writeFileSync } from "node:fs";

// one shared photographic treatment: the cast reads as six real people shot in the
// same session, not six unrelated fantasy illustrations. personality lives in the
// face, the posture, and the clothes — everything else stays constant.
const TREATMENT = "Head-and-shoulders portrait photograph of a real person, centered in frame at chest height, eyes toward the camera. Soft diffused daylight from the left, warm neutral taupe seamless studio backdrop, shallow depth of field, natural detailed skin texture. Modern everyday clothing, nothing theatrical or costumed. The look of a candid professional portrait of someone you could actually know in real life. Subject: ";

const subjects: Record<string, string> = {
  "narrator-chronicler": "a composed middle-aged man with warm thoughtful eyes and a slight knowing smile, salt-and-pepper hair, casual tweed jacket over a plain tee",
  "narrator-wit": "a sharp-featured young woman with a crooked playful grin and one raised eyebrow, mischief in her eyes, casual denim shirt",
  "narrator-poet": "a serene east-asian woman in her thirties with a distant gentle gaze and a soft wistful half-smile, loose natural linen shirt",
  "narrator-blade": "a lean man in his forties with a small scar through one eyebrow and a direct unsmiling stare, quiet intensity, plain dark henley",
  "narrator-hangman": "a gaunt older man with heavy solemn eyes and deep lines, quiet gravity in his expression, dark plain sweater",
  "narrator-confidant": "a warm black woman in her fifties with kind crinkled eyes and a genuine inviting smile, soft knitted cardigan",
};

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  for (const [id, subject] of Object.entries(subjects)) {
    console.log(`generating ${id}…`);
    const interaction = await ai.interactions.create({
      api_version: "v1beta",
      model: "gemini-nano-banana-3",
      store: false,
      input: [{ type: "text", text: TREATMENT + subject }],
    });
    const image = interaction.output_image;
    if (!image?.data) throw new Error(`no image for ${id}`);
    writeFileSync(`public/narrators/${id}.png`, Buffer.from(image.data, "base64"));
    console.log(`saved public/narrators/${id}.png`);
  }
}
void main();
