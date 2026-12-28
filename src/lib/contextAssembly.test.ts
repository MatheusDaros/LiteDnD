import { describe, expect, it } from "vitest";
import { transcriptSlice } from "./contextAssembly";
import type { GameSession } from "./types";

describe("transcriptSlice", () => {
  it("strips vector footers from GM messages but preserves player messages", () => {
    const playerText = "My note:\n---\nPOSSIBLE VECTORS:\n1. I discuss this list.";
    const session = {
      activeMessages: [
        {
          role: "gm", turnNumber: 2,
          rawText: "Mara opens the gate.\n---\nPOSSIBLE VECTORS:\n1. Courier checks the map",
        },
        { role: "player", turnNumber: 2, rawText: playerText },
      ],
    } as unknown as GameSession;

    expect(transcriptSlice(session, 2, 1000)).toEqual([
      { role: "gm", turnNumber: 2, text: "Mara opens the gate.\n" },
      { role: "player", turnNumber: 2, text: playerText },
    ]);
  });
});
