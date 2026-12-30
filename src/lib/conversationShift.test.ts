import { describe, expect, it } from "vitest";
import { resolvePickedShift } from "./conversationShift";
import type { ConversationShift } from "./types";

const joined: ConversationShift = { joining: ["mara"], leaving: [], ends: false };

describe("resolvePickedShift", () => {
  it("confirms a danger-tagged action that knowingly steps into danger", () => {
    expect(resolvePickedShift("danger", { ...joined, danger: "A guard can fight back." }, false)).toBe("confirm");
    expect(resolvePickedShift(null, { ...joined, danger: "A guard can fight back." }, false)).toBe("ask");
  });

  it("starts a new conversation only for a talk-tagged suggestion", () => {
    expect(resolvePickedShift("talk", joined, false)).toBe("confirm");
    expect(resolvePickedShift(null, joined, false)).toBe("decline");
    expect(resolvePickedShift(undefined, joined, false)).toBe("ask");
    expect(resolvePickedShift("danger", joined, false)).toBe("decline");
  });

  it("confirms a tagged joining-only beat in dialogue and asks otherwise", () => {
    expect(resolvePickedShift("talk", joined, true)).toBe("confirm");
    expect(resolvePickedShift(null, joined, true)).toBe("ask");
    expect(resolvePickedShift("danger", joined, true)).toBe("ask");
  });

  it("asks for any shift that leaves someone or ends the conversation", () => {
    expect(resolvePickedShift("talk", { joining: [], leaving: ["mara"], ends: false }, true)).toBe("ask");
    expect(resolvePickedShift("talk", { joining: [], leaving: [], ends: true }, true)).toBe("ask");
    expect(resolvePickedShift("talk", { joining: ["mara"], leaving: ["orin"], ends: false }, false)).toBe("ask");
  });
});
