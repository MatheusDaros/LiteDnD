// one-shot asset generation: landing page painted art shipped as static files.
// rerun only when the visual design changes — output is committed.
import { GoogleGenAI } from "@google/genai";
import { writeFileSync } from "node:fs";

const STYLE = "Rendered in one consistent style: realistic cinematic rendering — true-to-life proportions, natural detailed skin, fabric, and materials with film-quality volumetric lighting and rich natural color, the look of a high-budget fantasy film still. Everything in frame, including magic and the fantastic, appears physically real, captured on a live-action film set: crisp natural textures, photographic depth of field, the imperfect surface detail of the real world. When reference images are provided, consistency with their medium always wins over every other instruction here. ";

const pieces: Record<string, string> = {
  "hero-market": "Vertical composition, taller than wide. A rain-slicked night market in a fantasy city: neon-lit cables strung overhead between leaning stalls, an alchemist's glowing vials behind a wooden counter, a hooded figure half-turned in the foreground mist. Moody cyan and amber light, wet stone reflections, cinematic depth.",
  "world-harbor": "Wide cinematic composition. A harbor city built over a drowned older city: bronze bells half-submerged in retreating tide water, mudflats glittering, leaning tenements on wooden stilts, distant spire-tops breaking the sea surface, gulls in a grey-gold dawn sky.",
  "world-steampunk": "Wide cinematic composition. A steampunk metropolis at dusk: brass automata crossing a cobbled square, steam venting from ornate pipework, clockwork spires and gaslight, a massive gear-driven gate in the background, warm amber fog.",
  "world-forest": "Wide cinematic composition. An ancient mystical forest ruin: colossal moss-eaten stone arches entwined with glowing cyan lichen, godrays cutting through mist between giant trunks, a lone traveler with a lantern small in the frame.",
  "cta-vista": "Very wide cinematic composition, dark and atmospheric. A lone figure with a staff on a cliff edge at dusk looking over a vast fantasy valley: distant lit city, winding river, layered mountains, dramatic clouded sky with a break of golden light. Deep shadows, muted tones, the subject small — negative space in the upper half.",
};

async function main() {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  for (const [id, scene] of Object.entries(pieces)) {
    console.log(`generating ${id}…`);
    const interaction = await ai.interactions.create({
      api_version: "v1beta",
      model: "gemini-nano-banana-3",
      store: false,
      input: [{ type: "text", text: STYLE + scene }],
    });
    const image = interaction.output_image;
    if (!image?.data) throw new Error(`no image for ${id}`);
    writeFileSync(`public/art/${id}.png`, Buffer.from(image.data, "base64"));
    console.log(`saved public/art/${id}.png`);
  }
}
void main();
