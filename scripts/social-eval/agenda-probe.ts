// agenda-evolution probe: does extraction update agenda progress when fiction advances it?
import { GoogleGenAI } from "@google/genai";
import { buildLedgerExtractionPrompt } from "../../src/lib/prompts";
import { parseCampaignLedgerPatch, applyLedgerPatch } from "../../src/lib/ledger";
import { ledgerPatchJsonSchema } from "../../src/lib/geminiClient";

async function main() {
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

const session: any = {
  id: "probe", turnCount: 4, currentSceneLabel: "the pawnshop after hours",
  worldSettings: "A gritty harbor city.", characterSetup: "Rook, a smuggler.",
  activeMessages: [],
  ledger: { locations: [{ id: "loc_shop", label: "pawnshop" }], inventory: [], journal: [] },
  characterFacts: [
    { id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] },
    { id: "mara", name: "Mara", role: "Pawnbroker", knownFacts: [], ignorantOf: [], presentInScene: true, locationId: "loc_shop",
      agenda: { want: "own the pawnshop free of debt", scheme: "skimming fenced goods to pay off the ledger", leverage: "her book of secrets", progress: "barely begun — the debt is barely dented" } },
  ],
};

const gmText = "Mara slumps behind the counter, then slides a heavy envelope across to Rook. 'That's the last of it,' she breathes, barely believing the words. 'The debt is paid. The shop is mine — truly mine — as of tonight.' Her hands shake as she locks the ledger away.";

const prompt = buildLedgerExtractionPrompt(session as any, gmText, "I congratulate her.");
const response = await ai.models.generateContent({
  model: "gemini-helium",
  contents: prompt,
  config: { responseMimeType: "application/json", responseJsonSchema: ledgerPatchJsonSchema as never },
});
const patch = parseCampaignLedgerPatch(JSON.parse(response.text ?? "{}"));
console.log("agenda patch:", JSON.stringify(patch.characters?.find((c: { id: string }) => c.id === "mara")?.agenda ?? null));
const noProgress = !patch.characters?.find((c: { id: string }) => c.id === "mara")?.agenda?.progress;
console.log(noProgress ? "FAIL — agenda did not evolve though the fiction resolved it" : "PASS — extraction evolved the agenda");
}
void main();