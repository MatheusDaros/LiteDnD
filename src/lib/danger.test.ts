import { describe, expect, it } from "vitest";
import { activeDanger, closingReading, dangerBlocks, endedElsewhere, validDangerReading } from "./danger";
import type { ChatMessage, DangerReading } from "./types";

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

  it("leaves a safe arrival out of the block it closes, but keeps how the danger ended", () => {
    const arrival = message("g2", "gm", endedElsewhere(won, true));
    const messages = [message("g1", "gm", wolves), message("p2", "player"), arrival, message("p3", "player")];
    expect([...dangerBlocks(messages)]).toEqual([["g1", "g1"], ["p2", "g1"]]);
    expect(activeDanger({ activeMessages: messages })).toBeUndefined();
    expect(closingReading(messages.slice(0, 2), arrival)).toMatchObject({ ended: true, outcome: "Driven off" });
    expect(closingReading(messages.slice(0, 2))).toBe(wolves);
  });

  it("keeps a scene change inside the danger while the threat follows", () => {
    expect(endedElsewhere(wolves, true)).toBe(wolves);
    expect(endedElsewhere(won, false)).toBe(won);
  });

  it("starts a new stretch when danger returns after ending", () => {
    const messages = [message("g1", "gm", won), message("p2", "player"), message("g2", "gm", wolves)];
    expect([...dangerBlocks(messages)]).toEqual([["g1", "g1"], ["g2", "g2"]]);
  });

  it.each([null, {}, { title: " ", status: "" }, { title: "Fire", status: "", ended: false }, { title: "Fire", status: 3 }])("rejects a malformed reading: %j", (value) => {
    expect(validDangerReading(value)).toBe(false);
  });
});
