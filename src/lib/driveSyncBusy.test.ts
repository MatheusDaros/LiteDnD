import { beforeEach, describe, expect, it, vi } from "vitest";
import { driveSyncBusyStore } from "./driveSyncBusy";

describe("driveSyncBusyStore", () => {
  beforeEach(() => {
    driveSyncBusyStore.write(false);
  });

  it("keeps a started sync busy after one route instance unsubscribes", () => {
    const firstListener = vi.fn();
    const stopFirstSubscription = driveSyncBusyStore.subscribe(firstListener);

    driveSyncBusyStore.write(true);
    stopFirstSubscription();

    const secondListener = vi.fn();
    driveSyncBusyStore.subscribe(secondListener);
    expect(driveSyncBusyStore.read()).toBe(true);
    expect(firstListener).toHaveBeenCalledTimes(1);
    expect(secondListener).not.toHaveBeenCalled();
  });

  it("clears the shared busy state when the unfinished sync settles", () => {
    driveSyncBusyStore.write(true);
    const listener = vi.fn();
    driveSyncBusyStore.subscribe(listener);

    driveSyncBusyStore.write(false);

    expect(driveSyncBusyStore.read()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
