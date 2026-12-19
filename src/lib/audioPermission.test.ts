import { describe, expect, it, vi } from "vitest";
import { waitForPlaybackPermission } from "./audioPermission";

type FakeContext = Pick<AudioContext, "state" | "resume">;

describe("waitForPlaybackPermission", () => {
  it("does not wait indefinitely when the browser keeps autoplay permission pending", async () => {
    const context: FakeContext = {
      state: "suspended",
      resume: () => new Promise<void>(() => {}),
    };
    await expect(waitForPlaybackPermission(context, 5)).resolves.toBe(false);
  });

  it("allows playback when resume leaves the context running", async () => {
    const context: FakeContext = {
      state: "suspended",
      resume: vi.fn(async () => {
        (context as { state: AudioContextState }).state = "running";
      }),
    };
    await expect(waitForPlaybackPermission(context, 5)).resolves.toBe(true);
  });

  it("treats a rejected resume as blocked playback", async () => {
    const context: FakeContext = {
      state: "suspended",
      resume: () => Promise.reject(new Error("blocked")),
    };
    await expect(waitForPlaybackPermission(context, 5)).resolves.toBe(false);
  });

  it("can reuse a resume attempt started inside the original click gesture", async () => {
    const context: FakeContext = {
      state: "suspended",
      resume: vi.fn(() => new Promise<void>(() => {})),
    };
    const gestureAttempt = Promise.resolve().then(() => {
      (context as { state: AudioContextState }).state = "running";
    });
    await expect(waitForPlaybackPermission(context, 5, gestureAttempt)).resolves.toBe(true);
    expect(context.resume).not.toHaveBeenCalled();
  });
});
