import { expect, it } from "vitest";
import type { PlaytestEvent } from "../../src/lib/playtestRecorder";
import { heatmaps, promptStart, timeline } from "./timeline";

const save = (at: number, prose: string): PlaytestEvent => ({ at, kind: "save", view: "story", session: { id: "c", activeMessages: [{ id: "m", role: "gm", turnNumber: 1, prose, createdAt: new Date(at).toISOString() }] } });

it("prints a message once however often it is saved, and again when it is rewritten", () => {
  const text = timeline("v", [save(1000, "The bell rings."), save(2000, "The bell rings."), save(3000, "The bell cracks.")], []);
  expect(text.match(/The bell rings\./g)).toHaveLength(1);
  expect(text).toContain("00:00:03 GM turn 1 (rewritten): The bell cracks.");
});

it("leaves out turns played before the visit, unless they are rewritten in it", () => {
  const old = (at: number, prose: string): PlaytestEvent => ({ at, kind: "save", session: { id: "c", activeMessages: [{ id: "m", role: "gm", turnNumber: 1, prose, createdAt: new Date(10).toISOString() }] } });
  const text = timeline("v", [{ at: 500, kind: "start" }, old(1000, "The bell rings."), old(2000, "The bell cracks.")], []);
  expect(text).not.toContain("The bell rings.");
  expect(text).toContain("GM turn 1 (rewritten): The bell cracks.");
});

it("puts AI calls among the events by time and lists failures apart", () => {
  const call = { playSession: "v", model: "gemini-helium", at: new Date(1500).toISOString(), status: 429, prompt: { contents: [{ parts: [{ text: "Narrate the turn." }] }] }, reply: "", ms: 200, file: "ai/x.json" };
  const text = timeline("v", [{ at: 1000, kind: "view", view: "story" }, { at: 2000, kind: "click", view: "story", target: "button Send", control: true }], [call]);
  expect(text.indexOf("VIEW story")).toBeLessThan(text.lastIndexOf("AI FAILED 429"));
  expect(text.lastIndexOf("AI FAILED 429")).toBeLessThan(text.indexOf("CLICK button Send"));
  expect(text.split("## AI calls")[0]).toContain("Narrate the turn.");
  expect(text).toContain("cost unknown");
});

it("renders visibility transitions and failed turns in the timeline", () => {
  const text = timeline("v", [
    { at: 1000, kind: "visibility", state: "hidden" },
    { at: 2000, kind: "visibility", state: "visible" },
    { at: 3000, kind: "turn-failed", reason: "sync-busy" },
  ], []);
  expect(text).toContain("VISIBILITY hidden");
  expect(text).toContain("VISIBILITY visible");
  expect(text).toContain("TURN-FAILED sync-busy");
  expect(text).toContain("\n## Errors\n- 00:00:03 TURN-FAILED sync-busy");
});

it("names a call from the instructions wherever the API keeps them", () => {
  expect(promptStart({ systemInstruction: { parts: [{ text: "You are the GM." }] }, contents: [{ parts: [{ text: "Hi" }] }] })).toBe("You are the GM.");
  expect(promptStart({ input: [{ type: "text", text: "Paint" }] })).toBe("Paint");
});

it("keeps phone and desktop clicks on separate maps", () => {
  const click = (width: number): PlaytestEvent => ({ at: 1, kind: "click", view: "story", target: "a <b>", control: false, x: width / 2, y: 100, width, height: 800 });
  const maps = heatmaps([click(390), click(1280)]);
  expect(maps.map(({ name }) => name)).toEqual(["story-phone", "story-desktop"]);
  expect(maps[0].svg).toContain('cx="195.0"');
  expect(maps[0].svg).not.toContain("<b>");
});
