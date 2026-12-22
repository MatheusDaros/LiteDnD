import { describe, expect, it } from "vitest";
import { mergePlayerProfiles } from "./driveBackup";
import type { NarratorPersona, PlayerProfile } from "./narrator";

function narrator(id: string, updatedAt: string, voice = "Puck"): NarratorPersona {
  return {
    id, name: id, tagline: "", axes: { tone: 2, detail: 2, pressure: 2, pacing: 2 },
    styleNotes: "s", chatNotes: "c", ttsVoice: voice, createdAt: updatedAt, updatedAt,
  };
}

function profile(overrides: Partial<PlayerProfile>): PlayerProfile {
  return {
    version: 1, customNarrators: [], activeNarratorId: "narrator-chronicler",
    notesByNarrator: {}, recommendations: [], updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("player profile sync merge", () => {
  it("a deleted narrator stays deleted even when the other copy still holds it", () => {
    const deleted = profile({
      customNarrators: [],
      deletedNarrators: { rowan: "2026-01-10T00:00:00.000Z" },
    });
    const holder = profile({ customNarrators: [narrator("rowan", "2026-01-05T00:00:00.000Z")] });
    const merged = mergePlayerProfiles(deleted, holder)!;
    expect(merged.customNarrators).toHaveLength(0);
    expect(merged.deletedNarrators?.rowan).toBe("2026-01-10T00:00:00.000Z");
  });

  it("a narrator edited after its deletion tombstone survives", () => {
    const recreated = profile({ customNarrators: [narrator("rowan", "2026-01-12T00:00:00.000Z")] });
    const tombstoned = profile({ deletedNarrators: { rowan: "2026-01-10T00:00:00.000Z" } });
    const merged = mergePlayerProfiles(recreated, tombstoned)!;
    expect(merged.customNarrators).toHaveLength(1);
  });

  it("a newer selection does not erase an independently edited narrator", () => {
    // device A edited rowan's voice at t10; device B only switched selection at t11
    const editor = profile({
      customNarrators: [narrator("rowan", "2026-01-10T00:00:00.000Z", "Aoede")],
      activeNarratorUpdatedAt: "2026-01-01T00:00:00.000Z",
    });
    const switcher = profile({
      customNarrators: [narrator("rowan", "2026-01-05T00:00:00.000Z", "Puck")],
      activeNarratorId: "narrator-poet",
      activeNarratorUpdatedAt: "2026-01-11T00:00:00.000Z",
    });
    const merged = mergePlayerProfiles(editor, switcher)!;
    expect(merged.activeNarratorId).toBe("narrator-poet");
    expect(merged.customNarrators[0].ttsVoice).toBe("Aoede");
  });

  it("the older selection loses to the newer one", () => {
    const first = profile({ activeNarratorId: "narrator-wit", activeNarratorUpdatedAt: "2026-01-05T00:00:00.000Z" });
    const second = profile({ activeNarratorId: "narrator-blade", activeNarratorUpdatedAt: "2026-01-08T00:00:00.000Z" });
    expect(mergePlayerProfiles(first, second)!.activeNarratorId).toBe("narrator-blade");
    expect(mergePlayerProfiles(second, first)!.activeNarratorId).toBe("narrator-blade");
  });

  it("a selection naming a deleted custom narrator falls back to the Chronicler", () => {
    const selected = profile({
      activeNarratorId: "rowan", activeNarratorUpdatedAt: "2026-01-09T00:00:00.000Z",
    });
    const deleted = profile({ deletedNarrators: { rowan: "2026-01-10T00:00:00.000Z" } });
    expect(mergePlayerProfiles(selected, deleted)!.activeNarratorId).toBe("narrator-chronicler");
  });

  it("resolved recommendations are final against pending copies", () => {
    const pending = { id: "r1", narratorId: "narrator-wit", proposal: "p", note: "n", fingerprint: "f", status: "pending" as const, createdAt: "" };
    const dismissed = { ...pending, status: "dismissed" as const };
    const merged = mergePlayerProfiles(
      profile({ recommendations: [dismissed] }),
      profile({ recommendations: [pending] }),
    )!;
    expect(merged.recommendations[0].status).toBe("dismissed");
  });

  it("notes union by id across both copies", () => {
    const note = (id: string) => ({ id, text: id, source: "chat" as const, createdAt: "" });
    const merged = mergePlayerProfiles(
      profile({ notesByNarrator: { "narrator-wit": [note("a")] } }),
      profile({ notesByNarrator: { "narrator-wit": [note("b")] } }),
    )!;
    expect(merged.notesByNarrator["narrator-wit"]).toHaveLength(2);
  });
});
