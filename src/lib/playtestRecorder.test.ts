import { afterEach, beforeEach, expect, it, vi } from "vitest";

const event = (value: string) => ({ at: 1, kind: "click" as const, value });
let recorder: typeof import("./playtestRecorder");
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_PLAYTEST", "1");
  recorder = await import("./playtestRecorder");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("splits batches by size without losing or reordering events, even one bigger than the limit", () => {
  let events: import("./playtestRecorder").PlaytestEvent[] = [event("a"), event("b".repeat(500)), event("c"), event("d")];
  const seen: string[] = [];
  while (events.length) {
    const { lines, rest } = recorder.takeBatch(events, 120);
    seen.push(...lines.split("\n").map((line) => JSON.parse(line).value[0]));
    events = rest;
  }
  expect(seen).toEqual(["a", "b", "c", "d"]);
});

it("leaves out embedded pictures but keeps the text around them", () => {
  const { lines } = recorder.takeBatch([{ at: 1, kind: "save", session: { portrait: `data:image/png;base64,${"iVBO/+9".repeat(1000)}==`, name: "Tomas", icon: "data:image/png;base64,AAAA" } }]);
  expect(JSON.parse(lines).session).toEqual({ portrait: "[image/png, 7024 characters]", name: "Tomas", icon: "data:image/png;base64,AAAA" });
});

it("keeps visibility and failed-turn events in the recorded batch", async () => {
  const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  recorder.record("visibility", { state: "hidden" });
  recorder.record("visibility", { state: "visible" });
  recorder.record("turn-failed", { reason: "commit-refused" });

  expect(await recorder.flushPlaytest()).toBe(true);
  const body = fetchMock.mock.calls[0][1].body as Blob;
  const sent = await new Response(body.stream().pipeThrough(new DecompressionStream("gzip"))).text();
  expect(sent.split("\n").map((line) => JSON.parse(line))).toMatchObject([
    { kind: "visibility", state: "hidden" },
    { kind: "visibility", state: "visible" },
    { kind: "turn-failed", reason: "commit-refused" },
  ]);
});

it("sends a failed batch again under the same number, then moves on", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 })).mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  recorder.record("click");
  expect(await recorder.flushPlaytest()).toBe(false);
  recorder.record("click");
  expect(await recorder.flushPlaytest()).toBe(true);
  expect(fetchMock.mock.calls.map(([url]) => /batch=(\d+)/.exec(url)?.[1])).toEqual(["1", "1", "2"]);
});

it("does not let one rejected batch block the ones after it", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(null, { status: 413 })).mockImplementation(async () => new Response(null, { status: 204 })));
  recorder.record("click");
  expect(await recorder.flushPlaytest()).toBe(false);
  expect(await recorder.flushPlaytest()).toBe(true);
});

it("keeps a flag when the batch holding it is rejected", async () => {
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response(null, { status: 413 })).mockImplementation(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  recorder.record("click");
  recorder.record("flag", { text: "the dead man spoke" });
  expect(await recorder.flushPlaytest()).toBe(false);
  expect(await recorder.flushPlaytest()).toBe(true);
  const body = fetchMock.mock.calls[1][1].body as Blob;
  const sent = await new Response(body.stream().pipeThrough(new DecompressionStream("gzip"))).text();
  expect(sent).toContain("the dead man spoke");
  expect(sent).not.toContain('"kind":"click"');
});

it("records nothing on the normal site", async () => {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_PLAYTEST", "");
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const off = await import("./playtestRecorder");
  off.record("click");
  await off.flushPlaytest();
  expect(fetchMock).not.toHaveBeenCalled();
});
