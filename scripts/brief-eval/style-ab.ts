import { GoogleGenAI } from "@google/genai";
import { writeFileSync } from "node:fs";

const OLD_STYLE = "Rendered in one consistent style: realistic cinematic rendering — true-to-life proportions, natural detailed skin, fabric, and materials with film-quality volumetric lighting and rich natural color, the look of a high-budget fantasy film still. Fantasy elements are rendered as physically real. Never anime, manga, cel-shaded, cartoon, comic-book, or flat-illustration styled; never visibly painterly, impressionistic, or brushwork-textured. When reference images are provided, their medium overrides these exclusions — consistency with the reference always wins.";
const NEW_STYLE = "Rendered in one consistent style: realistic cinematic rendering — true-to-life proportions, natural detailed skin, fabric, and materials with film-quality volumetric lighting and rich natural color, the look of a high-budget fantasy film still. Everything in frame, including magic and the fantastic, appears physically real, captured on a live-action film set: crisp natural textures, photographic depth of field, the imperfect surface detail of the real world. When reference images are provided, consistency with their medium always wins over every other instruction here.";

const SUBJECT = "A sorceress channeling crackling arcane lightning between her hands in a rain-soaked stone courtyard at night, cinematic wide shot.";

void (async () => {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  for (const [tag, style] of [["old-negative", OLD_STYLE], ["new-positive", NEW_STYLE]] as const) {
    const interaction = await ai.interactions.create({
      api_version: "v1beta", model: "gemini-nano-banana-3", store: false,
      input: [{ type: "text", text: style + " " + SUBJECT }],
    });
    if (!interaction.output_image?.data) throw new Error("no image " + tag);
    writeFileSync(`/tmp/ab-${tag}.png`, Buffer.from(interaction.output_image.data, "base64"));
    console.log("saved /tmp/ab-" + tag + ".png");
  }
})();
