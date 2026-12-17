import { describe, expect, it } from "vitest";
import { parseGmResponse, parseImageDirectionResponse } from "./parser";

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

  it("does not mistake an in-world phrase or divider for the vectors footer", () => {
    const raw = "A note reads 'possible vectors: none'.\n---\nA door opens.";
    expect(parseGmResponse(raw)).toEqual({ gmTick: null, prose: raw, vectors: [] });
    expect(parseGmResponse("")).toEqual({ gmTick: null, prose: "", vectors: [] });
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
