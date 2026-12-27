import { describe, expect, it } from "vitest";
import { describeTurnFailure } from "./turnFailure";

const failure = (status: number, message = "") => Object.assign(new Error(message), { status });

describe("describeTurnFailure", () => {
  it.each([
    ["spending cap", failure(429, "Your project has exceeded its monthly spending cap."), /spending cap/],
    ["daily quota", failure(429, "Quota exceeded: GenerateRequestsPerDayPerProjectPerModel"), /today's allowance/],
    ["rate limit whose text mentions billing", failure(429, "You exceeded your current quota, please check your plan and billing details."), /limiting requests/],
    ["busy model", failure(429, "Resource exhausted. Please try again later."), /Google is busy/],
    ["bad key reported as 400", failure(400, "API key not valid. Please pass a valid API key. API_KEY_INVALID"), /API key/],
    ["forbidden", failure(403), /API key/],
    ["missing model", failure(404), /chosen model/],
    ["Google outage", failure(503), /having trouble/],
    ["offline", new TypeError("Failed to fetch"), /internet connection/],
  ])("explains a %s", (_, error, expected) => expect(describeTurnFailure(error)).toMatch(expected));

  it("blames neither the key nor the quota when the cause is unknown", () => {
    for (const error of [failure(400, "bad request"), new Error("No visible narration"), null, "oops"]) expect(describeTurnFailure(error)).toBe("The story could not continue. Try again in a moment.");
  });

  it("uses the caller's own sentence when the cause is unknown", () => {
    expect(describeTurnFailure(new Error("No image"), "The portrait could not be generated.")).toBe("The portrait could not be generated.");
    expect(describeTurnFailure(failure(503), "The portrait could not be generated.")).toMatch(/having trouble/);
  });
});
