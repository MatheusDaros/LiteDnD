import { describe, expect, it } from "vitest";
import { chooseRecorderMimeType, chunkSpeechSegments, musicMoodForGmTick, scriptCoversProse, voiceForSpeaker } from "./audio";

const segments = [
  { speaker: "Narrator", text: "Rain hits the windows.", style: "calm" },
  { speaker: "Piers", text: "We should leave.", style: "nervous" },
  { speaker: "Narrator", text: "He glances at the door.", style: "calm" },
];

describe("speech scripts", () => {
  it("keeps narrator and player voices distinct and deterministic", () => {
    expect(voiceForSpeaker("Narrator", "Ari", "Female")).toBe("Charon");
    expect(voiceForSpeaker("Narrator", "Ari", "Female", "Kore")).toBe("Kore");
    expect(voiceForSpeaker("ari", "Ari", "Female")).toBe("Leda");
    expect(voiceForSpeaker("ari", "Ari", "Male")).toBe("Alnilam");
    expect(voiceForSpeaker("Ari", "Ari Vale", "Female")).toBe("Leda");
    expect(voiceForSpeaker("Piers", "Ari", "Female")).toBe(voiceForSpeaker(" piers ", "Ari", "Female"));
    expect(voiceForSpeaker("Piers", "Ari", "Female")).not.toBe("Charon");
  });

  it("preserves order while splitting chunks at a third speaker", () => {
    const chunked = chunkSpeechSegments([
      ...segments,
      { speaker: "Mara", text: "Too late.", style: "cold" },
      { speaker: "Piers", text: "Run.", style: "afraid" },
    ]);
    expect(chunked).toHaveLength(2);
    expect(chunked[0].map(({ text }) => text)).toEqual(["Rain hits the windows.", "We should leave.", "He glances at the door."]);
    expect(chunked[1].map(({ speaker }) => speaker)).toEqual(["Mara", "Piers"]);
  });

  it("accepts exact coverage despite whitespace differences and rejects omitted prose", () => {
    const prose = "Rain hits the windows.\n\n\"We should leave,\" Piers says.";
    const script = [
      { speaker: "Narrator", text: "Rain hits the windows.", style: "calm" },
      { speaker: "Piers", text: "\"We should leave,\"", style: "nervous" },
      { speaker: "Narrator", text: "Piers says.", style: "calm" },
    ];
    expect(scriptCoversProse(prose, script)).toBe(true);
    expect(scriptCoversProse("Rain hits the windows.\"We should leave,\"Piers says.", script)).toBe(true);
    expect(scriptCoversProse(prose, [segments[0]])).toBe(false);
  });

  it("rejects scripts that join or split words", () => {
    expect(scriptCoversProse("The ice cream melts.", [
      { speaker: "Narrator", text: "The icecream melts.", style: "calm" },
    ])).toBe(false);
    expect(scriptCoversProse("The icecream melts.", [
      { speaker: "Narrator", text: "The ice", style: "calm" },
      { speaker: "Narrator", text: "cream melts.", style: "calm" },
    ])).toBe(false);
  });

  it("allows valid unspaced Thai word boundaries but rejects mid-word splits", () => {
    expect(scriptCoversProse("ฉันรักเธอมาก", [
      { speaker: "Narrator", text: "ฉันรัก", style: "calm" },
      { speaker: "Narrator", text: "เธอมาก", style: "calm" },
    ])).toBe(true);
    expect(scriptCoversProse("ฉันรักเธอมาก", [
      { speaker: "Narrator", text: "ฉ", style: "calm" },
      { speaker: "Narrator", text: "ันรักเธอมาก", style: "calm" },
    ])).toBe(false);
  });

  it("still validates punctuation-separated scripts without Intl.Segmenter", () => {
    const segmenter = Intl.Segmenter;
    Object.defineProperty(Intl, "Segmenter", { value: undefined, configurable: true });
    try {
      expect(scriptCoversProse("Rain hits the windows.\"We should leave,\"Piers says.", [
        { speaker: "Narrator", text: "Rain hits the windows.", style: "calm" },
        { speaker: "Piers", text: "\"We should leave,\"", style: "nervous" },
        { speaker: "Narrator", text: "Piers says.", style: "calm" },
      ])).toBe(true);
    } finally {
      Object.defineProperty(Intl, "Segmenter", { value: segmenter, configurable: true });
    }
  });
});

describe("music mood", () => {
  it("maps escalation and twists to tension and low-pressure modes to calm", () => {
    expect(musicMoodForGmTick("- **Outcome & Pacing:** Success | Mode: Escalate")).toBe("tension");
    expect(musicMoodForGmTick("Mode: Twist")).toBe("tension");
    expect(musicMoodForGmTick("Success | [Mode: Escalate]")).toBe("tension");
    expect(musicMoodForGmTick("Mode: Hook")).toBe("calm");
    expect(musicMoodForGmTick("Mode: Simmer")).toBe("calm");
    expect(musicMoodForGmTick(undefined)).toBe("calm");
  });
});

describe("recorder mime type", () => {
  it("uses the first supported browser recording format", () => {
    expect(chooseRecorderMimeType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(chooseRecorderMimeType(() => false)).toBeUndefined();
  });
});
