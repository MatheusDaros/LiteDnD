import { describe, expect, it } from "vitest";
import { activeDanger, continueAfterEnd, dangerBlocks, storyIsOver, validDangerReading } from "./danger";
import type { ChatMessage, DangerReading, GameSession } from "./types";

const message = (id: string, role: "player" | "gm", danger?: DangerReading): ChatMessage =>
  ({ id, role, turnNumber: 1, rawText: id, prose: id, createdAt: "", ...(danger ? { danger } : {}) });
const wolves: DangerReading = { title: "Pack of wolves", status: "Three circling you" };
const won: DangerReading = { ...wolves, status: "", ended: true, outcome: "Driven off" };

describe("danger", () => {
  it("lasts from the narration that begins it to the one that ends it", () => {
    const messages = [message("p1", "player"), message("g1", "gm", wolves), message("p2", "player"), message("g2", "gm", won), message("p3", "player"), message("g3", "gm")];
    expect([...dangerBlocks(messages)]).toEqual([["g1", "g1"], ["p2", "g1"], ["g2", "g1"]]);
    expect(activeDanger({ activeMessages: messages.slice(0, 3) })).toBe(wolves);
    expect(activeDanger({ activeMessages: messages.slice(0, 4) })).toBeUndefined();
  });

  it("starts a new stretch when danger returns after ending", () => {
    const messages = [message("g1", "gm", won), message("p2", "player"), message("g2", "gm", wolves)];
    expect([...dangerBlocks(messages)]).toEqual([["g1", "g1"], ["g2", "g2"]]);
  });

  it("lets the player carry on after an ending", () => {
    const session = { activeMessages: [message("g1", "gm", { ...won, storyOver: true })] } as GameSession;
    expect(storyIsOver(session)).toBe(true);
    const continued = continueAfterEnd(session);
    expect(storyIsOver(continued)).toBe(false);
    expect(validDangerReading(continued.activeMessages[0].danger)).toBe(true);
  });

  it.each([null, {}, { title: " ", status: "" }, { title: "Fire", status: "", ended: false }, { title: "Fire", status: 3 }])("rejects a malformed reading: %j", (value) => {
    expect(validDangerReading(value)).toBe(false);
  });
});
