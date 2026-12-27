import { describe, expect, it, vi } from "vitest";
import { enqueueImage } from "./imageQueue";

describe("enqueueImage", () => {
  it("runs concurrent tasks sequentially in FIFO order", async () => {
    const events: string[] = [];
    let releaseFirst: (() => void) | undefined;
    const first = enqueueImage(() => new Promise<void>((resolve) => {
      events.push("first:start");
      releaseFirst = () => {
        events.push("first:end");
        resolve();
      };
    }));
    const second = enqueueImage(async () => {
      events.push("second:start");
      events.push("second:end");
    });

    await Promise.resolve();
    expect(events).toEqual(["first:start"]);
    releaseFirst?.();
    await Promise.all([first, second]);

    expect(events).toEqual(["first:start", "first:end", "second:start", "second:end"]);
  });

  it("releases the slot when a task throws", async () => {
    const failure = new Error("image failed");
    const next = vi.fn(async () => "next");
    const first = enqueueImage(async () => { throw failure; });
    const second = enqueueImage(next);

    await expect(first).rejects.toBe(failure);
    await expect(second).resolves.toBe("next");
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("removes an aborted waiting task without running it", async () => {
    let releaseFirst: (() => void) | undefined;
    const first = enqueueImage(() => new Promise<void>((resolve) => {
      releaseFirst = resolve;
    }));
    const controller = new AbortController();
    const waitingTask = vi.fn(async () => "should not run");
    const waiting = enqueueImage(waitingTask, controller.signal);

    await Promise.resolve();
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    expect(waitingTask).not.toHaveBeenCalled();

    releaseFirst?.();
    await first;
  });
});
