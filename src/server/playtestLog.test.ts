import { expect, it } from "vitest";
import { spendName, spendTotalUsd } from "./playtestLog";

it("adds up a day's spend from the names alone, never rounding a small call down to free", () => {
  const at = "2026-12-26T20:00:00.000Z";
  expect(spendName(at, 0.0000001, "a")).toBe("spend/2026-12-26/a_1");
  expect(spendTotalUsd([spendName(at, 1.25, "a"), spendName(at, 0.05, "b"), "spend/2026-12-26/broken"])).toBeCloseTo(1.3);
  expect(spendTotalUsd([])).toBe(0);
});
