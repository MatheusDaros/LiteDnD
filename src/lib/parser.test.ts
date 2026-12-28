import { describe, expect, it } from "vitest";
import { parseGmResponse, parseGmTick, parseImageDirectionResponse, withoutVectorFooter } from "./parser";

describe("parseGmResponse", () => {
  it("separates the tick, prose, and numbered vectors without exposing protocol markers", () => {
    expect(parseGmResponse([
      "<GM_TICK>Hidden plan</gm_tick>",
      "",
      "A door creaks.",
      "---",
      "**POSSIBLE VECTORS:**",
      "1. Listen",
      "2. Knock",
      "3. Leave",
      "4. Wait",
      "*Or declare your own action.*",
      "+STOP_FLAG+",
    ].join("\r\n"))).toEqual({
      gmTick: "Hidden plan",
      prose: "A door creaks.",
      vectors: ["Listen", "Knock", "Leave", "Wait"],
    });
  });

  it("withholds a partial tick or its unfinished opener while streaming", () => {
    expect(parseGmResponse("<gm_tick>\nSecret</gm_t")).toEqual({
      gmTick: null, prose: "", vectors: [],
    });
    expect(parseGmResponse("<gm_t")).toEqual({ gmTick: null, prose: "", vectors: [] });
    expect(parseGmResponse("A door.\n---\n**POSSIBLE VECT")).toEqual({
      gmTick: null, prose: "A door.", vectors: [],
    });
  });

  it("keeps prose without a tick and removes the standalone stop flag", () => {
    expect(parseGmResponse("An echo. +STOP_FLAG+")).toEqual({
      gmTick: null, prose: "An echo.", vectors: [],
    });
  });

  it("recognizes escaped Markdown copied from the system prompt", () => {
    expect(parseGmResponse("A door.\n---\n\\*\\*POSSIBLE VECTORS:\\*\\*\n1\\. Wait")).toEqual({
      gmTick: null, prose: "A door.", vectors: ["Wait"],
    });
  });

  it("keeps an either-or vector as one suggestion", () => {
    expect(parseGmResponse("A guard waits.\n---\nPOSSIBLE VECTORS:\n1. I help the guard or leave before he looks up")).toMatchObject({
      vectors: ["I help the guard or leave before he looks up"],
    });
  });

  it("does not mistake an in-world phrase or divider for the vectors footer", () => {
    const raw = "A note reads 'possible vectors: none'.\n---\nA door opens.";
    expect(parseGmResponse(raw)).toEqual({ gmTick: null, prose: raw, vectors: [] });
    expect(parseGmResponse("")).toEqual({ gmTick: null, prose: "", vectors: [] });
  });
});

describe("withoutVectorFooter", () => {
  it("removes the parsed footer while preserving all preceding text exactly", () => {
    const prefix = "<gm_tick>\r\nprivate plan\r\n</gm_tick>\r\n<speech speaker=\"Mara\">“Hold.”</speech>\r\n";
    const raw = `${prefix}---\r\n\\*\\*POSSIBLE VECTORS:\\*\\*\r\n1\\. Courier checks the map\r\n`;
    expect(withoutVectorFooter(raw)).toBe(prefix);
  });

  it("leaves a message without a footer unchanged", () => {
    const raw = "A door opens.\r\nMara steps inside.\n";
    expect(withoutVectorFooter(raw)).toBe(raw);
  });

  it("leaves a prose mention of possible vectors unchanged", () => {
    const raw = "The map says possible vectors: north, east, or west.\nMara folds it.";
    expect(withoutVectorFooter(raw)).toBe(raw);
  });
});

describe("parseGmTick", () => {
  it("separates outcomes, NPC knowledge, clocks, the cut-off and extra notes", () => {
    expect(parseGmTick([
      "A short preface.",
      "- **Outcome & Pacing:** Success | Mode: Simmer",
      "- **NPC Knowledge Gate**: Mara (Cautious) -> KNOWS/BELIEVES: (the gate is closed) | IGNORANT OF: (the ferryman)",
      "- The watch has not reported back.",
      "- **World Facts & Clocks:** Search (2/4)",
      "  - The tide is turning.",
      "- **Scene Cut-Off Point:** Mara sets down the lantern.",
    ].join("\n"))).toEqual({
      outcomes: ["Success", "Mode: Simmer"],
      knowledge: [{ name: "Mara (Cautious)", knows: "the gate is closed", ignorant: "the ferryman" }],
      knowledgeNotes: ["The watch has not reported back."],
      clocks: ["Search (2/4)", "The tide is turning."],
      cutOff: ["Mara sets down the lantern."],
      notes: ["A short preface."],
    });
  });

  it("preserves unstructured tick text and accepts empty sections", () => {
    expect(parseGmTick("**Outcome & Pacing:**\nSomething happened.").outcomes).toEqual(["Something happened."]);
    expect(parseGmTick("Unstructured turn note").notes).toEqual(["Unstructured turn note"]);
    expect(Object.values(parseGmTick("  "))).toEqual([[], [], [], [], [], []]);
  });
});

describe("parseImageDirectionResponse", () => {
  it("parses numbered Markdown headers, including the optional exclusion subtitle", () => {
    expect(parseImageDirectionResponse([
      "1. **VISUAL CONTINUITY LEDGER (Updated):**",
      "- Ochre coat",
      "2. **PRIMARY IMAGE PROMPT (Copy-Paste Ready):** Candid brushwork in daylight.",
      "3. **NEGATIVE / EXCLUSION TAGS (Optional for SDXL/Midjourney):**",
      "No blue coat",
    ].join("\n"))).toEqual({
      ledger: "- Ochre coat",
      primaryPrompt: "Candid brushwork in daylight.",
      negativeTags: "No blue coat",
    });
  });

  it("accepts a missing optional third section without treating unknown text as a prompt", () => {
    expect(parseImageDirectionResponse("PRIMARY IMAGE PROMPT: A red door.")).toEqual({
      ledger: "", primaryPrompt: "A red door.", negativeTags: "",
    });
    expect(parseImageDirectionResponse("Unstructured response")).toEqual({
      ledger: "", primaryPrompt: "", negativeTags: "",
    });
  });
});
