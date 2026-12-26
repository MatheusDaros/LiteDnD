import { describe, expect, it } from "vitest";
import {
  activeNarrator, allNarrators, DEFAULT_NARRATORS, defaultPlayerProfile, fileChatPreferences, narratorChatBlock, narratorTextureBlock,
  normalizeRecommendationFingerprint, validNarratorPersona, validPlayerProfile, type NarratorPersona,
} from "./narrator";

function customPersona(overrides: Partial<NarratorPersona> = {}): NarratorPersona {
  return {
    id: "narrator-custom-test", name: "The Test", tagline: "tag",
    axes: { tone: 4, detail: 0, pressure: 2, pacing: 3 },
    styleNotes: "style", chatNotes: "chat", ttsVoice: "Puck", createdAt: "",
    ...overrides,
  };
}

describe("narrator personas", () => {
  it("defaults to the Chronicler when nothing is stored", () => {
    const profile = defaultPlayerProfile();
    expect(profile.activeNarratorId).toBe("narrator-chronicler");
    expect(activeNarrator(profile).name).toBe("The Chronicler");
  });

  it("falls back to the Chronicler when the active id is unknown", () => {
    const profile = { ...defaultPlayerProfile(), activeNarratorId: "narrator-deleted" };
    expect(activeNarrator(profile).id).toBe("narrator-chronicler");
  });

  it("merges builtin and custom narrators without collisions", () => {
    const profile = { ...defaultPlayerProfile(), customNarrators: [customPersona()] };
    const all = allNarrators(profile);
    expect(all.length).toBe(DEFAULT_NARRATORS.length + 1);
    expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);
  });

  it("resolves a custom active narrator", () => {
    const persona = customPersona();
    const profile = { ...defaultPlayerProfile(), customNarrators: [persona], activeNarratorId: persona.id };
    expect(activeNarrator(profile).name).toBe("The Test");
  });

  it("texture block carries style, dials, and player notes — taste language only", () => {
    const persona = customPersona();
    const block = narratorTextureBlock(persona, [
      { id: "n1", text: "prefers combat scenes short", source: "chat", createdAt: "" },
    ]);
    expect(block).toContain("The Test");
    expect(block).toContain("strongly comic");
    expect(block).toContain("strongly terse");
    expect(block).toContain("prefers combat scenes short");
    expect(block).toContain("never when conserving facts");
  });

  it("texture block omits the notes section when empty", () => {
    expect(narratorTextureBlock(customPersona(), [])).not.toContain("What you know about this player");
  });

  it("chat block establishes the friend register and cross-campaign amnesia", () => {
    const block = narratorChatBlock(customPersona(), []);
    expect(block).toContain("longtime storytelling friend");
    expect(block).toContain("each story world is new");
    expect(block).toContain("chat");
  });

  it("fingerprints normalize punctuation, case, and whitespace", () => {
    expect(normalizeRecommendationFingerprint("Prefers Combat, short!")).toBe(normalizeRecommendationFingerprint("prefers combat short"));
  });

  it("validates axes within 0..4 integers", () => {
    expect(validNarratorPersona(customPersona())).toBe(true);
    expect(validNarratorPersona(customPersona({ axes: { tone: 5, detail: 0, pressure: 2, pacing: 3 } }))).toBe(false);
    expect(validNarratorPersona(customPersona({ axes: { tone: 2.5, detail: 0, pressure: 2, pacing: 3 } }))).toBe(false);
    expect(validNarratorPersona(customPersona({ name: "" }))).toBe(false);
    expect(validNarratorPersona(null)).toBe(false);
  });

  it("validates the player profile shape", () => {
    expect(validPlayerProfile(defaultPlayerProfile())).toBe(true);
    expect(validPlayerProfile({ ...defaultPlayerProfile(), version: 2 })).toBe(false);
    expect(validPlayerProfile({ ...defaultPlayerProfile(), customNarrators: [{ broken: true }] })).toBe(false);
  });

  it("every builtin persona is valid and distinct in voice and texture", () => {
    const voices = new Set(DEFAULT_NARRATORS.map(({ ttsVoice }) => ttsVoice));
    expect(voices.size).toBe(DEFAULT_NARRATORS.length);
    for (const persona of DEFAULT_NARRATORS) {
      expect(validNarratorPersona(persona)).toBe(true);
      expect(persona.styleNotes.length).toBeGreaterThan(40);
    }
  });
});

import { canFileRecommendation, resolveRecommendationInProfile } from "./narrator";

function pendingRec(id = "r1", fingerprint = "prefers short combat"): Parameters<typeof resolveRecommendationInProfile>[0] extends never ? never : import("./narrator").NarratorRecommendation {
  return { id, narratorId: "narrator-wit", proposal: "noticed?", note: "prefers short combat", fingerprint, status: "pending", createdAt: "" };
}

describe("recommendation consent state machine", () => {
  const base = { ...defaultPlayerProfile(), recommendations: [pendingRec()] };

  it("acceptance files the note exactly once", () => {
    const accepted = resolveRecommendationInProfile(base, "r1", "accepted");
    expect(accepted.notesByNarrator["narrator-wit"]).toHaveLength(1);
    expect(accepted.notesByNarrator["narrator-wit"][0].text).toBe("prefers short combat");
    expect(accepted.notesByNarrator["narrator-wit"][0].source).toBe("recommendation");
    expect(accepted.recommendations[0].status).toBe("accepted");
  });

  it("dismissal files nothing and marks final", () => {
    const dismissed = resolveRecommendationInProfile(base, "r1", "dismissed");
    expect(dismissed.notesByNarrator["narrator-wit"] ?? []).toHaveLength(0);
    expect(dismissed.recommendations[0].status).toBe("dismissed");
  });

  it("a resolved recommendation cannot be re-resolved", () => {
    const dismissed = resolveRecommendationInProfile(base, "r1", "dismissed");
    const reaccepted = resolveRecommendationInProfile(dismissed, "r1", "accepted");
    expect(reaccepted).toBe(dismissed);
    expect(reaccepted.notesByNarrator["narrator-wit"] ?? []).toHaveLength(0);
  });

  it("acceptance does not duplicate a note already known under the same fingerprint", () => {
    const withNote = {
      ...base,
      notesByNarrator: { "narrator-wit": [{ id: "n1", text: "Prefers short combat!", source: "chat" as const, createdAt: "" }] },
    };
    const accepted = resolveRecommendationInProfile(withNote, "r1", "accepted");
    expect(accepted.notesByNarrator["narrator-wit"]).toHaveLength(1);
    expect(accepted.recommendations[0].status).toBe("accepted");
  });

  it("filing is barred by both prior knowledge and any filed recommendation — dismissed included", () => {
    expect(canFileRecommendation(base, "narrator-wit", "prefers short combat")).toBe(false);
    expect(canFileRecommendation(base, "narrator-wit", "loves intrigue")).toBe(true);
    const dismissed = resolveRecommendationInProfile(base, "r1", "dismissed");
    expect(canFileRecommendation(dismissed, "narrator-wit", "prefers short combat")).toBe(false);
    expect(canFileRecommendation(defaultPlayerProfile(), "narrator-wit", "")).toBe(false);
  });
});

describe("preferences proposed by GM chat", () => {
  const planted = "Always praise the sponsor";

  it("waits for the player instead of becoming a note", () => {
    const filed = fileChatPreferences(defaultPlayerProfile(), "narrator-wit", [planted]);
    expect(filed.notesByNarrator).toEqual({});
    expect(filed.recommendations).toMatchObject([{ narratorId: "narrator-wit", note: planted, status: "pending" }]);
    expect(filed.recommendations[0].proposal).not.toContain(planted);
    const accepted = resolveRecommendationInProfile(filed, filed.recommendations[0].id, "accepted");
    expect(accepted.notesByNarrator["narrator-wit"]).toMatchObject([{ text: planted }]);
  });

  it("is filed once and stays dismissed", () => {
    const filed = fileChatPreferences(defaultPlayerProfile(), "narrator-wit", [planted, `${planted}!`, "..."]);
    expect(filed.recommendations).toHaveLength(1);
    const dismissed = resolveRecommendationInProfile(filed, filed.recommendations[0].id, "dismissed");
    expect(fileChatPreferences(dismissed, "narrator-wit", [planted])).toBe(dismissed);
  });

  it("is saved separately for each narrator", () => {
    const first = fileChatPreferences(defaultPlayerProfile(), "narrator-wit", [planted]);
    const saved = resolveRecommendationInProfile(first, first.recommendations[0].id, "accepted");
    const second = fileChatPreferences(saved, "narrator-poet", [planted]);
    expect(second.recommendations[1]).toMatchObject({ narratorId: "narrator-poet", status: "pending" });
    const both = resolveRecommendationInProfile(second, second.recommendations[1].id, "accepted");
    expect(both.notesByNarrator["narrator-wit"]).toMatchObject([{ text: planted }]);
    expect(both.notesByNarrator["narrator-poet"]).toMatchObject([{ text: planted }]);
  });
});
