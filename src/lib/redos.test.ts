import { describe, expect, it } from "vitest";
import { parseDialogue } from "./dialogue";
import { applyLedgerPatch } from "./ledger";
import { parseMeasurement } from "./measurements";
import { parseGmResponse, parseGmTick, parseImageDirectionResponse, splitVoicedIntent, stripJsonFence, stripTitleQuotes } from "./parser";
import { createEmptyCampaignLedger } from "./types";

const spaces = " ".repeat(40_000);
const match = (text: string) => [{ text }];

// each input took seconds or worse under backtracking or nested scans; linear parsing takes milliseconds
function fast<T>(run: () => T): T {
  const started = performance.now();
  const result = run();
  expect(performance.now() - started).toBeLessThan(500);
  return result;
}

describe("worst-case untrusted text", () => {
  it.each([
    ["later speech tags behind an open quote", `<speech>"${'a" '.repeat(3000)}${'<speech>"'.repeat(600)}${'"</speech>'.repeat(3700)}`],
    ["an unterminated speech tag full of attribute characters", `<speech ${"a".repeat(60_000)}`],
    ["a long run of closing tags", "</speech>".repeat(20_000)],
    ["many nested tagged quotes", `${'<speech>"'.repeat(6000)}${'"</speech>'.repeat(6000)}`],
    ["many sibling tagged quotes", '<speech>"a"</speech>'.repeat(8000)],
  ])("parses dialogue with %s", (_label, paragraph) => {
    fast(() => parseDialogue(paragraph, match));
  });

  it.each([
    ["a knowledge line without an arrow", `a${spaces}b`],
    ["a knowledge line with an arrow and a space run", `a -> knows: b${spaces}c`],
    ["an outcome with a space run", `a${spaces}b`, "Outcome & Pacing"],
    ["a heading followed by a line separator", "", `NPC Knowledge Gate:${spaces}y\u2028x`],
  ])("parses a GM tick with %s", (_label, line, heading = "NPC Knowledge Gate") => {
    fast(() => parseGmTick(`${heading}\n${line}`));
  });

  it("parses a vector heading with a space run", () => {
    fast(() => parseGmResponse(`Prose\nPOSSIBLE VECTORS:${spaces}x`));
  });

  it("parses an image heading with a space run", () => {
    fast(() => parseImageDirectionResponse(`PRIMARY IMAGE PROMPT${" ".repeat(3000)}x`));
  });

  it("reads a measurement with an unclosed parenthesis and a digit run", () => {
    fast(() => parseMeasurement("height", `(${"1".repeat(60_000)}`, "metric"));
  });

  it("stacks inventory next to an imported item name with spaced parentheses", () => {
    const ledger = createEmptyCampaignLedger();
    ledger.inventory.push({ id: "item", name: `coins${"   (a)".repeat(13)}!`, quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1 });
    fast(() => applyLedgerPatch(
      { characterFacts: [], ledger },
      { inventory: [{ op: "add", name: "rope", quantity: 1, holder: { type: "player" } }] },
      2, "2026-12-18T00:00:00.000Z",
    ));
  });
});

describe("linear replacements for backtracking cleanups", () => {
  it("splits a voiced intent from the narration without rescanning blank lines", () => {
    expect(splitVoicedIntent("YOU: I wave.\n\n  GUARD: Halt.")).toEqual({ voicedIntent: "I wave.", rest: "GUARD: Halt." });
    expect(splitVoicedIntent('YOU: *I sit.* "An ale."\n\n*He grunts.*\n\nGUARD: Aye.')).toEqual({ voicedIntent: '*I sit.* "An ale."', rest: "*He grunts.*\n\nGUARD: Aye." });
    expect(splitVoicedIntent('YOU: "An ale."\n\n"And quickly."\n\nHe grunts.')).toEqual({ voicedIntent: '"An ale."\n\n"And quickly."', rest: "He grunts." });
    for (const more of ["„Und schnell.“", "「早く」", "« Vite. »", "— Rápido."]) {
      expect(splitVoicedIntent(`YOU: "An ale."\n\n${more}\n\nHe grunts.`)).toEqual({ voicedIntent: `"An ale."\n\n${more}`, rest: "He grunts." });
    }
    expect(splitVoicedIntent("YOU: I wave.")).toEqual({ voicedIntent: "I wave.", rest: "" });
    expect(splitVoicedIntent("The gate opens.")).toEqual({ rest: "The gate opens." });
    expect(splitVoicedIntent("YOU:")).toEqual({ rest: "YOU:" });
    fast(() => splitVoicedIntent(`YOU: a${"\n".repeat(40_000)}b`));
  });

  it("strips quotes around a title", () => {
    expect(stripTitleQuotes("“The Long Road”")).toBe("The Long Road");
    fast(() => stripTitleQuotes(`a${"'".repeat(60_000)}a`));
  });

  it("strips a JSON code fence", () => {
    expect(stripJsonFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
    fast(() => stripJsonFence(`a${spaces}b`));
  });
});
