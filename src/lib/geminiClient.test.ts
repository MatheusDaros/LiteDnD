import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  askGmChat,
  buildArrivalRelationshipPrompt,
  assessCharacterWorldFit,
  assessConversationShift,
  classifyVectors,
  compressChapter,
  directSceneImagePrompt,
  evaluateTurnDecisions,
  extractLedgerUpdate,
  inferArrivalRelationships,
  inferStartingRelationships,
  generateCampaignTitle,
  planDiceCheck,
  generateCharacterSuggestions,
  generateMusicTheme,
  buildShownThoughtPrompt,
  buildDeeperThoughtPrompt,
  deepenNpcThought,
  revealNpcThought,
  generateSceneImage,
  generateTurnaroundReferences,
  generateWorldBrief,
  reviseWorldBrief,
  renderWorldBrief,
  scriptNarration,
  synthesizeSpeech,
  transcribeAudio,
  reviseReferencePortrait,
  reviseSetupWithAssistant,
  recallNarrationJournalMemories,
  resetRecallEvidence,
  observePlayerPreference,
  streamNarration,
  validateApiKey,
  assessDanger,
  IMAGE_STYLE_CONTRACT,
  bakePlayerAction,
  buildLedgerPatchSchema,
} from "./geminiClient";
import { buildNarrationContext, IMAGE_DIRECTION_SYSTEM_PROMPT } from "./prompts";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession, type JournalEntry } from "./types";

const sdk = vi.hoisted(() => ({
  options: [] as unknown[],
  generateContent: vi.fn(),
  generateContentStream: vi.fn(),
  decide: vi.fn(),
  interact: vi.fn(),
  upload: vi.fn(),
  deleteFile: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  ThinkingLevel: { MINIMAL: "MINIMAL", LOW: "LOW", MEDIUM: "MEDIUM", HIGH: "HIGH" },
  GoogleGenAI: class {
    constructor(options: unknown) { sdk.options.push(options); }
    models = { generateContent: sdk.generateContent, generateContentStream: sdk.generateContentStream };
    decisions = { create: sdk.decide };
    interactions = { create: sdk.interact };
    files = { upload: sdk.upload, delete: sdk.deleteFile };
  },
}));

const apiKey = "fixture-not-a-real-key";
const session: GameSession = {
  id: "s",
  title: "A night at the harbor",
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  worldPrompt: "A coastal city",
  characterPrompt: "A courier", difficulty: "normal",
  chapters: [{
    id: "c1", chapterNumber: 1, title: "The debt", summary: "Ari owes three coins.",
    compressedAt: "2026-12-01T00:00:00Z", turnRange: [1, 2],
  }],
  activeMessages: [{
    id: "m", role: "gm", turnNumber: 3, rawText: "The tide rises.", prose: "The tide rises.",
    createdAt: "2026-12-01T00:00:00Z",
  }],
  characterFacts: [{
    id: "ari", name: "Ari", knownFacts: ["The lock is broken"],
    ignorantOf: ["The map is missing"], visualAnchor: "Ochre coat",
  }],
  ledger: createEmptyCampaignLedger(),
  visualContinuityLedger: "Amber light",
  currentSceneLabel: "The pier",
  pendingCompression: null,
  turnCount: 3,
  recentSceneImageIds: [],
  gmChat: [],
  narrationTweaks: [],
};

describe("classifyVectors", () => {
  const playerSession = {
    ...session,
    characterFacts: [{ id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] }],
  };
  const choice = (label: string) => ({
    type: "choice",
    choice: label,
    confidence: 0.9,
    probabilities: { none: label === "none" ? 0.9 : 0.05, talk: label === "talk" ? 0.9 : 0.05, danger: label === "danger" ? 0.9 : 0.05 },
  });

  it("maps constrained choice labels and uses the bounded decision-model prompt", async () => {
    const onGenerationCost = vi.fn();
    const vectors = ["Ari asks Mara what she heard", "Ari climbs the broken ladder", "Ari checks the map"];
    sdk.decide.mockResolvedValueOnce({
      answers: { label_1: choice("talk"), label_2: choice("danger"), label_3: choice("none") },
      usage: { total_input_tokens: 40, total_output_tokens: 10, total_thought_tokens: 0, total_tokens: 50 },
    });

    await expect(classifyVectors({
      apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: playerSession,
      narration: "The ladder sways over the dark canal.", vectors, onGenerationCost,
    })).resolves.toEqual(["talk", "danger", null]);

    expect(sdk.decide.mock.lastCall?.[0].input).toContain(`You label the player's suggested next actions in a tabletop RPG. Give each numbered suggestion one label, in order:
- "talk": taking it starts a back-and-forth conversation with someone the player character is not already talking with: asking them something, telling them something that invites a reply, greeting or confronting them. A single whispered instruction or warning that needs no answer is "none".
- "danger": it is risky right now. It would likely need a dice roll, and failing could get the character hurt, caught, exposed or into a fight: attacking or provoking someone, sneaking past or casting a spell near someone who must not notice, climbing or leaping somewhere perilous.
- "none": anything else, such as moving on, looking, waiting, checking an item or map, or talking with someone the character is already in conversation with.
If a suggestion is both, answer "danger". Judge each suggestion by the scene as the latest narration leaves it.`);
    expect(sdk.decide.mock.lastCall?.[0].input).toContain(
      "Player character: Ari\nAlready in conversation with: nobody\nLatest narration:\nThe ladder sways over the dark canal.\nSuggestions:\n1. Ari asks Mara what she heard\n2. Ari climbs the broken ladder\n3. Ari checks the map",
    );
    expect(sdk.decide.mock.lastCall?.[0]).toMatchObject({
      api_version: "v1beta",
      model: DEFAULT_MODEL_CONFIG.decisionModel,
      questions: {
        label_1: { type: "choice", criteria: { none: "", talk: "", danger: "" } },
        label_2: { type: "choice", criteria: { none: "", talk: "", danger: "" } },
        label_3: { type: "choice", criteria: { none: "", talk: "", danger: "" } },
      },
    });
    expect(sdk.options.at(-1)).toMatchObject({ httpOptions: { timeout: 8_000 } });
    expect(onGenerationCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "turn-decisions" }));
  });

  it("returns null for a wrong-length or invalid classification", async () => {
    sdk.decide.mockResolvedValueOnce({ answers: { label_1: choice("talk") } })
      .mockResolvedValueOnce({ answers: { label_1: choice("none"), label_2: choice("unknown") } });
    await expect(classifyVectors({
      apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: playerSession,
      narration: "The canal is quiet.", vectors: ["Ari asks", "Ari waits"],
    })).resolves.toBeNull();
    await expect(classifyVectors({
      apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: playerSession,
      narration: "The canal is quiet.", vectors: ["Ari asks", "Ari waits"],
    })).resolves.toBeNull();
  });

  it("limits narration context and names the current dialogue participants", async () => {
    const dialogueSession: GameSession = {
      ...playerSession,
      characterFacts: [...playerSession.characterFacts, { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] }],
      activeDialogue: { participantIds: ["mara"], startedAtTurn: 3, volatility: "calm", exchangesSinceExtraction: 0 },
    };
    sdk.decide.mockResolvedValueOnce({ answers: { label_1: choice("none") } });
    const narration = "x".repeat(2_501);

    await classifyVectors({
      apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: dialogueSession,
      narration, vectors: ["Ari checks the map"],
    });

    const contents = sdk.decide.mock.lastCall?.[0].input as string;
    expect(contents).toContain("Already in conversation with: Mara Vale");
    expect(contents).toContain(`Latest narration:\n${"x".repeat(2_500)}`);
    expect(contents).not.toContain("x".repeat(2_501));
  });

  it("returns null when classification fails", async () => {
    sdk.decide.mockRejectedValueOnce(new Error("offline"));
    await expect(classifyVectors({
      apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: playerSession,
      narration: "The canal is quiet.", vectors: ["Ari waits"],
    })).resolves.toBeNull();
  });
});

beforeEach(() => {
  vi.resetAllMocks();
  sdk.options.length = 0;
});

it("includes declined notes and earlier chapters in player preference observations", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"proposal":"","note":""}' });

  await expect(observePlayerPreference({
    apiKey,
    model: DEFAULT_MODEL_CONFIG.mechanicsModel,
    playerInputs: ["I ask about the debt.", "I skip the fight."],
    existingNotes: ["Likes measured pacing."],
    declinedNotes: ["Keep combat scenes brief."],
    endedChapter: { title: "The Debt", summary: "Ari owes three coins." },
    earlierChapters: [{ title: "The Approach", summary: "Ari waited at the harbor." }],
  })).resolves.toBeNull();

  const prompt = sdk.generateContent.mock.calls[0]?.[0].contents as string;
  expect(prompt).toContain("## Observations the player declined (never propose these again, even reworded)\n[\"Keep combat scenes brief.\"]");
  expect(prompt).toContain("## Earlier chapters (oldest first)\nThe Approach: Ari waited at the harbor.");
  const endedChapterSection = "## The chapter that just ended\nThe Debt: Ari owes three coins.";
  const playerInputsSection = "## Player inputs from the chapter that just ended (oldest first)";
  expect(prompt).toContain(endedChapterSection);
  expect(prompt.indexOf(endedChapterSection)).toBeLessThan(prompt.indexOf(playerInputsSection));
});

it("validates an API key with a minimal generation request", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: "OK" }).mockResolvedValueOnce({ text: "" });
  await expect(validateApiKey({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel })).resolves.toBeUndefined();
  expect(sdk.generateContent).toHaveBeenCalledExactlyOnceWith({
    model: DEFAULT_MODEL_CONFIG.mechanicsModel,
    contents: "Reply with the word OK.",
    config: { maxOutputTokens: 32, thinkingConfig: { thinkingLevel: "MINIMAL" } },
  });
  await expect(validateApiKey({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel })).rejects.toThrow("key validation");
});

it("uses low rather than unsupported minimal thinking on newer non-Helium models", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: "OK" });
  await expect(validateApiKey({ apiKey, model: "gemini-4-neon" })).resolves.toBeUndefined();
  expect(sdk.generateContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    config: { maxOutputTokens: 32, thinkingConfig: { thinkingLevel: "LOW" } },
  }));
});

it("does not send thinking levels to legacy preview models", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: "OK" });
  await expect(validateApiKey({ apiKey, model: "gemini-3.1-pro-preview" })).resolves.toBeUndefined();
  expect(sdk.generateContent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    config: { maxOutputTokens: 32 },
  }));
});

it("answers GM questions separately and accepts only well-formed permanent tweaks", async () => {
  const request = { apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session, question: "Where is Ari?" };
  sdk.generateContent.mockResolvedValueOnce({ text: '{"reply":"At the harbor.","permanentTweaks":[]}' })
    .mockResolvedValueOnce({ text: '{"reply":"Understood.","permanentTweaks":["Use shorter paragraphs."]}' })
    .mockResolvedValueOnce({ text: '{"reply":"Understood.","permanentTweaks":[" Slow the pacing. ","Increase the difficulty.","Slow the pacing."]}' })
    .mockResolvedValueOnce({ text: '{"reply":"Bad shape","permanentTweaks":[42]}' });
  await expect(askGmChat(request)).resolves.toEqual({ reply: "At the harbor.", permanentTweaks: [], playerPreferences: [] });
  await expect(askGmChat({ ...request, question: "Always use shorter paragraphs." }))
    .resolves.toMatchObject({ permanentTweaks: ["Use shorter paragraphs."] });
  await expect(askGmChat({ ...request, question: "Make the game slower and increase the difficulty" }))
    .resolves.toMatchObject({ permanentTweaks: ["Slow the pacing.", "Increase the difficulty."] });
  expect(sdk.generateContent.mock.lastCall?.[0].contents).toContain("Do not include NSFW content anymore");
  await expect(askGmChat({ ...request, question: " " })).rejects.toThrow("Ask a question first");
  await expect(askGmChat(request)).rejects.toThrow("invalid GM chat response");
  expect(sdk.generateContentStream).not.toHaveBeenCalled();
  expect(buildNarrationContext({ ...session, narrationTweaks: ["Use shorter paragraphs."] }, "I wait.", false))
    .toMatch(/^## PERMANENT NARRATION TWEAKS \(PLAYER DIRECTIVES — BINDING\)[\s\S]*?\["Use shorter paragraphs\."\]/);
  expect(buildNarrationContext(session, "I wait.", false)).not.toContain("PERMANENT NARRATION TWEAKS");
});

it("generates concise campaign titles and rejects overlong or empty results", async () => {
  const request = { apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, worldPrompt: session.worldPrompt, characterPrompt: session.characterPrompt };
  sdk.generateContent.mockResolvedValueOnce({ text: '{"title":"  “Salt and Debt”  "}' })
    .mockResolvedValueOnce({ text: '{"title":"This campaign title is intentionally far too long to keep"}' })
    .mockResolvedValueOnce({ text: '{"title":"   "}' });
  await expect(generateCampaignTitle(request)).resolves.toBe("Salt and Debt");
  expect(sdk.generateContent.mock.lastCall?.[0].contents).toContain("2 to 5 words");
  await expect(generateCampaignTitle(request)).rejects.toThrow("invalid campaign title");
  await expect(generateCampaignTitle(request)).rejects.toThrow("invalid campaign title");
});

it("assesses age gender height and weight against the world without blocking unusual choices", async () => {
  const request = {
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, worldPrompt: "A low-magic medieval kingdom.",
    characterProperties: { name: "Ari", age: "1", gender: "None", height: "9 ft", weight: "40 lb" },
  };
  sdk.generateContent.mockResolvedValueOnce({ text: '{"hasConcerns":true,"warning":"A genderless nine-foot, forty-pound body is outside the kingdom’s known peoples.","consequences":"Crowds may fear or hunt the character, while fragile construction and scarce clothing become recurring problems."}' })
    .mockResolvedValueOnce({ text: '{"hasConcerns":false,"warning":"ignored","consequences":"ignored"}' });
  await expect(assessCharacterWorldFit(request)).resolves.toEqual({
    hasConcerns: true,
    warning: "A genderless nine-foot, forty-pound body is outside the kingdom’s known peoples.",
    consequences: "Crowds may fear or hunt the character, while fragile construction and scarce clothing become recurring problems.",
  });
  expect(sdk.generateContent.mock.calls[0][0].contents).toContain('"age":"1"');
  expect(sdk.generateContent.mock.calls[0][0].contents).toContain('"height":"9 ft"');
  expect(sdk.generateContent.mock.calls[0][0].contents).not.toContain("Ari");
  await expect(assessCharacterWorldFit(request)).resolves.toEqual({ hasConcerns: false, warning: "", consequences: "" });
});

it("includes an acknowledged world-fit caution in the game context", () => {
  expect(buildNarrationContext({ ...session, worldFitNote: "The body is unnatural here. Possible consequences: crowds react with fear." }, "I wait.", false))
    .toContain("## Character World-fit Caution\nThe body is unnatural here. Possible consequences: crowds react with fear.");
});

it("uses Google Search only when the setup assistant chooses an outside reference", async () => {
  const request = {
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "world" as const,
    draft: "A cyberpunk city.", instruction: "Make it more like Zelda",
    history: [{ role: "user" as const, text: "I want a world like FFVII but with the lore of The Witcher" }],
  };
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":true,"searchQuery":"Zelda world structure and lore","updatesDraft":true}' })
    .mockResolvedValueOnce({
      text: '{"reply":"I wove in Zelda-like regions and mystery.","draft":"A cyberpunk city of neon districts, ancient dungeons, and forgotten magic.","draftChanged":true,"characterProperties":{}}',
      candidates: [{ groundingMetadata: { groundingChunks: [
        { web: { uri: "https://example.org/zelda", title: "Zelda lore" } },
        { web: { uri: "javascript:bad" } },
      ] } }],
    });
  await expect(reviseSetupWithAssistant(request)).resolves.toEqual({
    reply: "I wove in Zelda-like regions and mystery.",
    draft: "A cyberpunk city of neon districts, ancient dungeons, and forgotten magic.",
    draftChanged: true,
    usedWebSearch: true,
    searchQuery: "Zelda world structure and lore",
    sources: [{ title: "Zelda lore", url: "https://example.org/zelda" }],
  });
  expect(sdk.generateContent).toHaveBeenCalledTimes(2);
  expect(sdk.generateContent.mock.calls[0][0].contents).toContain("Make it more like Zelda");
  expect(sdk.generateContent.mock.calls[0][0].config.tools).toBeUndefined();
  expect(sdk.generateContent.mock.calls[0][0].config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  expect(sdk.generateContent.mock.calls[1][0].config.tools).toEqual([{ googleSearch: {} }]);
  expect(sdk.generateContent.mock.calls[1][0].config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
});

it("retries a searched setup revision once when Google returns no grounding metadata", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":true,"searchQuery":"FFVII world Witcher lore","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Initial ungrounded answer.","draft":"A cyberpunk city.","draftChanged":false,"characterProperties":{}}' })
    .mockResolvedValueOnce({
      text: '{"reply":"Researched the crossover.","draft":"A tiered megacity haunted by contracted monsters.","draftChanged":true,"characterProperties":{}}',
      candidates: [{ groundingMetadata: {
        webSearchQueries: ["Final Fantasy VII world setting"],
        groundingChunks: [{ web: { uri: "https://example.org/ffvii", title: "FFVII world" } }],
      } }],
    });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "world",
    draft: "A cyberpunk city.", instruction: "I want a world like FFVII but with the lore of The Witcher",
  })).resolves.toMatchObject({
    draftChanged: true,
    usedWebSearch: true,
    searchQuery: "Final Fantasy VII world setting",
    sources: [{ title: "FFVII world", url: "https://example.org/ffvii" }],
  });
  expect(sdk.generateContent).toHaveBeenCalledTimes(3);
  expect(sdk.generateContent.mock.calls[2][0].config.systemInstruction).toContain("MANDATORY SEARCH");
  expect(sdk.generateContent.mock.calls[1][0].config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  expect(sdk.generateContent.mock.calls[2][0].config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
});

it("edits simple setup changes directly and synchronizes explicit character properties", async () => {
  const request = {
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character" as const,
    draft: "A cautious courier.", world: "A port city", instruction: "Make him 7ft tall",
    characterProperties: { name: "Ari", height: "178 cm" },
    history: [],
  };
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Updated his height and presence.","draft":"A cautious courier who towers over crowds at seven feet tall.","draftChanged":true,"characterProperties":{"height":"7 ft / 213 cm","gender":"woman"}}' });
  await expect(reviseSetupWithAssistant(request)).resolves.toMatchObject({
    draftChanged: true,
    usedWebSearch: false,
    characterProperties: { height: "7 ft / 213 cm", gender: "Female" },
    sources: [],
  });
  expect(sdk.generateContent.mock.calls[1][0].config.tools).toBeUndefined();
  expect(sdk.generateContent.mock.calls[1][0].config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
  expect(sdk.generateContent.mock.calls[1][0].config.responseMimeType).toBe("application/json");
  expect(JSON.stringify(sdk.generateContent.mock.calls[1][0].config.responseJsonSchema)).toContain('"enum":["Male","Female","None"]');
  const sent = JSON.parse(sdk.generateContent.mock.calls[1][0].contents);
  expect(sent).toMatchObject({
    kind: "character",
    currentDraft: "A cautious courier.",
    world: "A port city",
    playerRequest: "Make him 7ft tall",
    characterProperties: request.characterProperties,
    webSearch: { use: false },
  });
});

it("ignores drafts and invented properties returned for blank-character advice", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":false}' })
    .mockResolvedValueOnce({ text: '{"reply":"A mercenary works best with a debt or employer.","draft":"Mira Voss is an unsolicited mercenary draft.","draftChanged":true,"characterProperties":{"gender":"Female"}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character",
    draft: "", instruction: "What would make a mercenary interesting?", characterProperties: {},
  })).resolves.toMatchObject({ characterProperties: {}, draftChanged: false, draft: "" });
  const sent = JSON.parse(sdk.generateContent.mock.calls[1][0].contents);
  expect(sent).toMatchObject({ updatesDraft: false, completeInitialCharacter: false });
  expect(sdk.generateContent.mock.calls[1][0].config.responseJsonSchema.properties.characterProperties.required).toBeUndefined();
});

it("requires complete explicit properties for an initial character concept", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Created a complete mercenary concept.","draft":"Mira Voss is a compact, sharp-eyed mercenary shaped by corporate security work and slum debts.","draftChanged":true,"characterProperties":{"name":"Mira Voss","gender":"Female","age":"34","height":"5 ft 6 in / 168 cm","weight":"145 lb / 66 kg"}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character",
    draft: "", instruction: "Human mercenary", characterProperties: {},
  })).resolves.toMatchObject({
    characterProperties: {
      name: "Mira Voss", gender: "Female", age: "34", height: "5 ft 6 in / 168 cm", weight: "145 lb / 66 kg",
    },
  });
  const sent = JSON.parse(sdk.generateContent.mock.calls[1][0].contents);
  expect(sent.completeInitialCharacter).toBe(true);
  expect(sdk.generateContent.mock.calls[1][0].config.responseJsonSchema.properties.characterProperties.required)
    .toEqual(["name", "gender", "age", "height", "weight"]);
});

it("does not overwrite the draft when an advice reply reports no draft change", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Add a competing faction and a deadline.","draft":"A rewritten draft the player did not request.","draftChanged":false,"characterProperties":{}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "world",
    draft: "A port city with one thieves’ guild.", instruction: "What would make this tenser?",
  })).resolves.toMatchObject({
    draft: "A port city with one thieves’ guild.",
    draftChanged: false,
  });
});

it("drops assistant gender values outside the allowed dropdown options", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Adjusted the concept.","draft":"A cautious courier.","draftChanged":false,"characterProperties":{"gender":"non-binary"}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character",
    draft: "A cautious courier.", instruction: "Make them non-binary", characterProperties: {},
  })).resolves.toMatchObject({ characterProperties: {} });
});

it("preserves explicit empty character properties so requested fields can be cleared", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Removed his age.","draft":"A cautious courier of unstated age.","draftChanged":true,"characterProperties":{"age":"  "}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character",
    draft: "A cautious courier.", instruction: "Remove his age", characterProperties: { age: "28" },
  })).resolves.toMatchObject({ characterProperties: { age: "" } });
});

it("omits character property updates that do not change the current fields", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"Age is already unstated.","draft":"A cautious courier.","draftChanged":false,"characterProperties":{"age":"  "}}' });
  await expect(reviseSetupWithAssistant({
    apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "character",
    draft: "A cautious courier.", instruction: "Remove his age", characterProperties: {},
  })).resolves.toMatchObject({ characterProperties: {}, draftChanged: false });
});

it("rejects blank setup assistant requests and malformed structured revisions", async () => {
  const request = { apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, kind: "world" as const, draft: "A port city", instruction: " " };
  await expect(reviseSetupWithAssistant(request)).rejects.toThrow("Tell the assistant");
  expect(sdk.generateContent).not.toHaveBeenCalled();
  sdk.generateContent.mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: "{\"reply\":\"x\",}" })
    .mockResolvedValueOnce({ text: '{"needsWebSearch":false,"searchQuery":"","updatesDraft":true}' })
    .mockResolvedValueOnce({ text: '{"reply":"","draft":"A port city"}' });
  const validRequest = { ...request, instruction: "Make it futuristic" };
  await expect(reviseSetupWithAssistant(validRequest)).rejects.toThrow("malformed setup revision JSON");
  await expect(reviseSetupWithAssistant(validRequest)).rejects.toThrow("invalid setup revision");
});

it("generates world-specific suggestion pills and rejects an empty or unusable set", async () => {
  const request = { apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, worldPrompt: " A flooded city. " };
  await expect(generateCharacterSuggestions({ ...request, worldPrompt: " " })).rejects.toThrow("world");
  expect(sdk.generateContent).not.toHaveBeenCalled();
  const suggestions = [
    { label: "Tide runner", snippet: "I carry news across the flooded streets." },
    { label: "Ferry debtor", snippet: "I owe my boat to the ferry guild." },
    { label: "Bell diver", snippet: "I dive for bells lost to the tide." },
    { label: "Map thief", snippet: "I stole a chart of the city before the flood." },
  ];
  sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ suggestions }) })
    .mockResolvedValueOnce({ text: JSON.stringify({ suggestions: [] }) })
    .mockResolvedValueOnce({ text: JSON.stringify({ suggestions: [...suggestions.slice(0, 3), { label: "Bad", snippet: " " }] }) });
  await expect(generateCharacterSuggestions(request)).resolves.toEqual(suggestions);
  expect(sdk.generateContent.mock.lastCall?.[0].contents).toContain("A flooded city.");
  await expect(generateCharacterSuggestions(request)).rejects.toThrow("suggestions");
  await expect(generateCharacterSuggestions(request)).rejects.toThrow("suggestions");
});

describe("streamNarration", () => {
  const params = {
    apiKey, model: DEFAULT_MODEL_CONFIG.narrationModel,
    systemInstruction: "System", prompt: "Open the scene",
  };

  it("delivers deltas in order and returns the assembled text", async () => {
    sdk.generateContentStream.mockResolvedValue((async function* () {
      yield { text: "A" };
      yield {};
      yield { text: " door" };
    })());
    const onChunk = vi.fn();
    await expect(streamNarration({ ...params, onChunk })).resolves.toBe("A door");
    expect(onChunk.mock.calls).toEqual([["A"], [" door"]]);
    expect(sdk.generateContentStream).toHaveBeenCalledWith({
      model: params.model, contents: params.prompt, config: { systemInstruction: params.systemInstruction, thinkingConfig: { thinkingLevel: "LOW" } },
    });
  });

  it("uses the selected narration thinking level instead of the automatic low level", async () => {
    sdk.generateContentStream.mockResolvedValue((async function* () { yield { text: "A door" }; })());
    await expect(streamNarration({ ...params, thinkingLevel: "high", onChunk: vi.fn() })).resolves.toBe("A door");
    expect(sdk.generateContentStream).toHaveBeenCalledWith({
      model: params.model, contents: params.prompt, config: { systemInstruction: params.systemInstruction, thinkingConfig: { thinkingLevel: "HIGH" } },
    });
  });

  it("does not send thinking levels to unknown custom models", async () => {
    sdk.generateContentStream.mockResolvedValue((async function* () { yield { text: "A door" }; })());
    await expect(streamNarration({ ...params, model: "legacy-custom-model", onChunk: vi.fn() })).resolves.toBe("A door");
    expect(sdk.generateContentStream).toHaveBeenCalledWith({
      model: "legacy-custom-model", contents: params.prompt, config: { systemInstruction: params.systemInstruction },
    });
  });

  it("rejects an empty response and does not call the SDK without a key", async () => {
    sdk.generateContentStream.mockResolvedValue((async function* () { yield {}; })());
    const onChunk = vi.fn();
    await expect(streamNarration({ ...params, onChunk })).rejects.toThrow("no narration");
    await expect(streamNarration({ ...params, apiKey: "", onChunk })).rejects.toThrow("API key");
    expect(sdk.generateContentStream).toHaveBeenCalledTimes(1);
    expect(onChunk).not.toHaveBeenCalled();
  });

  it("retries a capacity error once before emitting chunks", async () => {
    vi.useFakeTimers();
    try {
      const busy = Object.assign(new Error("Google is busy"), { status: 429 });
      sdk.generateContentStream.mockRejectedValueOnce(busy)
        .mockResolvedValueOnce((async function* () { yield { text: "The door opens." }; })());
      const onChunk = vi.fn();
      const onBusyRetry = vi.fn();
      const result = streamNarration({ ...params, onChunk, onBusyRetry });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(1);
      expect(onBusyRetry).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBe("The door opens.");
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(2);
      expect(onChunk.mock.calls).toEqual([["The door opens."]]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not retry a capacity error after a chunk was emitted", async () => {
    const busy = Object.assign(new Error("Google is busy"), { status: 429 });
    sdk.generateContentStream.mockResolvedValueOnce((async function* () {
      yield { text: "A fragment." };
      throw busy;
    })());
    const onChunk = vi.fn();
    const onBusyRetry = vi.fn();
    await expect(streamNarration({ ...params, onChunk, onBusyRetry })).rejects.toBe(busy);
    expect(sdk.generateContentStream).toHaveBeenCalledOnce();
    expect(onChunk.mock.calls).toEqual([["A fragment."]]);
    expect(onBusyRetry).not.toHaveBeenCalled();
  });

  it("throws the third capacity error after five- and fifteen-second waits", async () => {
    vi.useFakeTimers();
    try {
      const errors = [1, 2, 3].map((attempt) => Object.assign(new Error(`Busy ${attempt}`), { status: 429 }));
      sdk.generateContentStream.mockRejectedValueOnce(errors[0]).mockRejectedValueOnce(errors[1]).mockRejectedValueOnce(errors[2]);
      const onBusyRetry = vi.fn();
      const result = streamNarration({ ...params, onChunk: vi.fn(), onBusyRetry });
      const rejection = expect(result).rejects.toBe(errors[2]);

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(1);
      expect(onBusyRetry).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(2);
      expect(onBusyRetry).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      await rejection;
      expect(sdk.generateContentStream).toHaveBeenCalledTimes(3);
      expect(onBusyRetry).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("aborts a capacity backoff with the narration request", async () => {
    vi.useFakeTimers();
    try {
      const controller = new AbortController();
      const busy = Object.assign(new Error("Google is busy"), { status: 429 });
      sdk.generateContentStream.mockRejectedValueOnce(busy);
      const result = streamNarration({ ...params, signal: controller.signal, onChunk: vi.fn() });
      const rejection = expect(result).rejects.toMatchObject({ name: "AbortError" });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.generateContentStream).toHaveBeenCalledOnce();
      controller.abort();
      await rejection;
      expect(sdk.generateContentStream).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("evaluateTurnDecisions", () => {
  const params = {
    apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel,
    playerInput: "I read the note", previousScene: "The pier", latestProse: "A bell rings.",
    isFirstTurn: false,
  };

  it("asks three independent questions in one request and uses the calibrated boolean scores", async () => {
    sdk.decide.mockResolvedValue({ answers: {
      is_ooc_compress: { type: "noul", noul: 0.1 },
      scene_changed: { type: "noul", noul: 0.5 },
      chapter_boundary: { type: "noul", noul: 0.9 },
    } });
    await expect(evaluateTurnDecisions(params)).resolves.toEqual({
      isOocCompress: false, sceneChanged: false, chapterBoundary: true,
    });
    expect(sdk.decide).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      api_version: "v1beta", model: "gemini-decision-2",
      questions: {
        is_ooc_compress: expect.objectContaining({ type: "noul" }),
        scene_changed: expect.objectContaining({ type: "noul" }),
        chapter_boundary: expect.objectContaining({ type: "noul" }),
      },
    }));
  });

  it("passes active chapter context and turn count into the boundary judgment", async () => {
    sdk.decide.mockResolvedValue({ answers: {
      is_ooc_compress: { type: "noul", noul: 0.1 },
      scene_changed: { type: "noul", noul: 0.2 },
      chapter_boundary: { type: "noul", noul: 0.8 },
    } });
    await evaluateTurnDecisions({ ...params, chapterContext: "turn 1 player: deliver the token", chapterTurnCount: 7 });
    const input = JSON.parse(sdk.decide.mock.calls[0][0].input);
    expect(input).toMatchObject({ chapterContext: "turn 1 player: deliver the token", chapterTurnCount: 7 });
  });

  it("keeps an opening scene on failure and does not infer a boundary from missing answers", async () => {
    sdk.decide.mockRejectedValueOnce(new Error("Unavailable")).mockResolvedValueOnce({});
    await expect(evaluateTurnDecisions({ ...params, isFirstTurn: true })).resolves.toEqual({
      isOocCompress: false, sceneChanged: true, chapterBoundary: false, degraded: true,
    });
    await expect(evaluateTurnDecisions(params)).resolves.toEqual({
      isOocCompress: false, sceneChanged: false, chapterBoundary: false, degraded: true,
    });
  });
});


describe("narration journal recall", () => {
  beforeEach(() => resetRecallEvidence());
  function memory(id: string, text: string, tags: string[] = []) {
    return {
      id, turnNumber: 2, kind: "event" as const, text, provenance: "observed" as const,
      actorIds: [], witnessIds: ["ari"], informedIds: [], importance: 3,
      tags, aboutEntryIds: [], status: "active" as const, supersedes: [], createdAt: "",
    };
  }
  const rankAnswers = (probabilities: Record<string, number>, noul = 0.8) => ({
    answers: {
      memory_needed: { type: "noul", noul },
      relevant_memories: { type: "choice", choice: "none", confidence: 0.9, probabilities },
    },
  });

  it("scores gate and ranking in one decision call and returns semantic matches", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.8, none: 0.1 }));
    await expect(recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I mention our old kitchenware gag." })).resolves.toEqual({ memories: [semantic] });
    expect(sdk.decide).toHaveBeenCalledTimes(1);
    expect(sdk.decide.mock.calls[0][0].input).toContain("very small ladle");
    expect(sdk.decide.mock.calls[0][0].questions).toMatchObject({ memory_needed: { type: "noul" }, relevant_memories: { type: "choice" } });
  });

  it("serves precise lexical matches even when the gate says no episodic recall is needed", async () => {
    const exact = memory("j_key", "The iron key opens the blue door.", ["iron key", "blue door"]);
    const recallSession = { ...session, ledger: { ...session.ledger, journal: [exact] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_key: 0.0 }, 0.1));
    await expect(recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I unlock the blue door." })).resolves.toEqual({ memories: [exact] });
    expect(sdk.decide).toHaveBeenCalledTimes(1);
  });

  it("selects world pressures fresh each turn when their trigger matches, never cached", async () => {
    const pressure = { id: "pressure-1", name: "Hunger", trigger: "when the vampire has not fed", mechanics: "the hunger clock tightens; frenzy risk grows" };
    const recallSession = {
      ...session,
      ledger: { ...session.ledger, journal: [memory("j1", "Ari fed last week.", [])] },
      systemPressures: [pressure],
    };
    sdk.decide.mockResolvedValueOnce({
      answers: {
        memory_needed: { type: "noul", noul: 0.8 },
        relevant_memories: { type: "choice", choice: "none", confidence: 0.9, probabilities: { j1: 0.7 } },
        relevant_pressures: { type: "choice", choice: "pressure-1", confidence: 0.9, probabilities: { "pressure-1": 0.8, none: 0.1 } },
      },
    });
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I resist the thirst gnawing at me." });
    expect(result.pressures).toEqual([pressure]);
    // below-threshold pressure stays out of context
    sdk.decide.mockResolvedValueOnce({
      answers: {
        memory_needed: { type: "noul", noul: 0.8 },
        relevant_memories: { type: "choice", choice: "none", confidence: 0.9, probabilities: { j1: 0.7 } },
        relevant_pressures: { type: "choice", choice: "none", confidence: 0.9, probabilities: { "pressure-1": 0.02, none: 0.9 } },
      },
    });
    const quiet = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I browse the market stalls." });
    expect(quiet.pressures).toBeUndefined();
    // the decision input carries the pressure definitions so the ranker can judge triggers
    expect(sdk.decide.mock.calls[0][0].input).toContain("hunger clock");
    expect(sdk.decide.mock.calls[0][0].input).toContain("when the vampire has not fed");
  });

  it("omits single-criterion choice questions entirely — decision API requires two options", async () => {
    // no pressures declared: relevant_pressures must not exist in the call, or the API 400s
    // and the campaign loses semantic recall to the degraded fallback
    const plain = { ...session, ledger: { ...session.ledger, journal: [memory("j1", "Ari owes three coins.", [])] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j1: 0.7 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: plain, playerInput: "I pay the debt." });
    expect(sdk.decide.mock.calls[0][0].questions).not.toHaveProperty("relevant_pressures");
    expect(sdk.decide.mock.calls[0][0].questions).toHaveProperty("relevant_memories");
    // and with an empty journal the memory question likewise cannot exist
    const young = { ...session, systemPressures: [{ id: "pressure-1", name: "Hunger", trigger: "unfed", mechanics: "frenzy" }] };
    sdk.decide.mockResolvedValueOnce({
      answers: {
        memory_needed: { type: "noul", noul: 0.2 },
        relevant_pressures: { type: "choice", choice: "pressure-1", confidence: 0.9, probabilities: { "pressure-1": 0.9, none: 0.05 } },
      },
    });
    const young1 = { ...young, ledger: { ...session.ledger, journal: [] } };
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: young1, playerInput: "I feed." });
    expect(sdk.decide.mock.calls[1][0].questions).not.toHaveProperty("relevant_memories");
    expect(sdk.decide.mock.calls[1][0].questions).toHaveProperty("relevant_pressures");
    expect(result.pressures).toHaveLength(1);
  });

  it("falls back to precise deterministic recall when the decision ranker fails", async () => {
    const exact = memory("j_key", "The iron key opens the blue door.", ["iron key", "blue door"]);
    const recallSession = { ...session, ledger: { ...session.ledger, journal: [exact] } };
    sdk.decide.mockRejectedValueOnce(new Error("ranker unavailable"));
    await expect(recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I unlock the blue door." })).resolves.toEqual({ memories: [exact], degraded: true, failureStage: "memory-rank" });
  });

  it("damps flicker: posterior evidence carries a memory through a low-scoring follow-up turn", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, turnCount: 5, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.8 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I tease Ari about the spoon gag." });
    // next turn the ranker wobbles low — the decayed posterior (0.8 * 0.7 = 0.56) still carries it
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.02 }));
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: { ...recallSession, turnCount: 6 }, playerInput: "go on" });
    expect(result.memories.map(({ id }) => id)).toContain("j_joke");
  });

  it("lets weak evidence decay below threshold instead of persisting forever", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, turnCount: 5, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.4 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I tease Ari about the spoon gag." });
    // eight unreinforced turns later: 0.4 * 0.7^8 < 0.05 — nothing surfaces anymore
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.0 }, 0.7));
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: { ...recallSession, turnCount: 13 }, playerInput: "I examine the harbor lighthouse mechanism." });
    expect(result.memories.map(({ id }) => id)).not.toContain("j_joke");
  });

  it("flushes the posterior when the scene changes", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, turnCount: 5, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.8 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I tease Ari about the spoon gag." });
    const movedSession = { ...recallSession, turnCount: 6, currentSceneLabel: "the docks at midnight" };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.0 }, 0.3));
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: movedSession, playerInput: "I ask Ari about kitchenware." });
    expect(result.memories.map(({ id }) => id)).not.toContain("j_joke");
  });

  it("serves the decayed posterior when the gate vetoes retrieval mid-scene", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, turnCount: 5, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.8 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I tease Ari about the spoon gag." });
    // a pivot-feeling input plus a gate veto must not annihilate recall: evidence beats nothing
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.0 }, 0.2));
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: { ...recallSession, turnCount: 6 }, playerInput: "Was it the well?" });
    expect(result.memories.map(({ id }) => id)).toContain("j_joke");
  });

  it("carries freshly written memories along even when the posterior knows nothing about them", async () => {
    const semantic = memory("j_joke", "Ari called the spoon a very small ladle.", ["spoon"]);
    const recallSession = { ...session, turnCount: 5, ledger: { ...session.ledger, journal: [semantic] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.8 }));
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I tease Ari about the spoon gag." });
    const freshMemory = { ...memory("j_fresh", "Odile slipped the note under the door.", ["note"]), turnNumber: 6 };
    const withFresh = { ...recallSession, turnCount: 6, ledger: { ...session.ledger, journal: [semantic, freshMemory] } };
    sdk.decide.mockResolvedValueOnce(rankAnswers({ j_joke: 0.3, j_fresh: 0.0 }));
    const result = await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: withFresh, playerInput: "I wait by the fire." });
    expect(result.memories.map(({ id }) => id)).toContain("j_fresh");
  });
});

describe("mechanics and scene direction", () => {
  const params = { apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session };

  it("extracts a validated compact ledger delta and accepts a no-op update", async () => {
    const patch = {
      locations: [{ id: "loc_tavern", label: "Tavern" }],
      playerLocationId: "loc_tavern",
      inventory: [{ op: "add", id: "item_key", name: "brass key", quantity: 1, holder: { type: "player" } }],
      journal: [{ id: "journal_key", kind: "inventory", text: "Ari picked up the brass key.", provenance: "observed", witnessIds: ["ari"], locationResolution: "final-scene", importance: 3 }],
    };
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify(patch) })
      .mockResolvedValueOnce({ text: "{}" });
    const input = { ...params, latestGmRaw: "Ari refuses to talk.", playerInput: "I take the key" };
    await expect(extractLedgerUpdate(input)).resolves.toMatchObject({ playerLocationId: "loc_tavern" });
    await expect(extractLedgerUpdate(input)).resolves.toEqual({});
    expect(sdk.generateContent).toHaveBeenCalledWith(expect.objectContaining({
      contents: expect.stringContaining("Ari refuses to talk."),
      config: expect.objectContaining({
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "MINIMAL" },
      }),
    }));
    expect(sdk.generateContent.mock.calls[0][0].contents).toContain("compact delta, never a full snapshot");
    expect(sdk.generateContent.mock.calls[0][0].contents).toContain("Characters absent from the scene cannot hear its dialogue");
    expect(sdk.generateContent.mock.calls[0][0].contents).toContain("I take the key");
  });

  it("lets the mechanics preference override the automatic extraction level", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: "{}" });
    await expect(extractLedgerUpdate({ ...params, thinkingLevel: "high", latestGmRaw: "Ari refuses to talk.", playerInput: "I wait" })).resolves.toEqual({});
    expect(sdk.generateContent).toHaveBeenCalledWith(expect.objectContaining({
      config: expect.objectContaining({ thinkingConfig: { thinkingLevel: "HIGH" } }),
    }));
  });

  it("infers starting relationships with a closed NPC-id schema and minimal thinking", async () => {
    const relationshipSession: GameSession = {
      ...session,
      worldPrompt: "The Salted Lantern is a quiet inn.",
      characterPrompt: "Ari Vance is a courier whose sister Mara owns the inn.",
      characterFacts: [
        { id: "ari", name: "Ari Vance", isPlayer: true, knownFacts: [], ignorantOf: [] },
        { id: "mara-vale", name: "Mara Vale", role: "innkeeper", knownFacts: [], ignorantOf: [] },
      ],
    };
    sdk.generateContent.mockResolvedValueOnce({
      text: JSON.stringify({ relationships: [{ characterId: "mara-vale", history: "Mara is Ari's estranged sister.", trust: -1, warmth: -1, respect: 0 }] }),
    });
    await expect(inferStartingRelationships({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session: relationshipSession }))
      .resolves.toEqual([{ characterId: "mara-vale", history: "Mara is Ari's estranged sister.", trust: -1, warmth: -1, respect: 0 }]);
    const call = sdk.generateContent.mock.calls[0][0];
    const schema = call.config.responseJsonSchema;
    expect(call.contents).toContain("Decide how the player character and each listed character already know each other before the story starts, using only what the world brief and character sheet establish or clearly imply, including the canon of a named setting. Return one item per listed character who has an established shared history — family, friend, rival, mentor, enemy, former lover, debtor, schoolmate, employer — and omit everyone else: they start as strangers. history: one sentence stating the tie and where it stands now. trust, warmth and respect: where that character's disposition toward the player character starts, each from -2 to 2 (0 neutral, ±1 notable, ±2 defining); respect covers both admiration and fear.");
    expect(call.contents).toContain("Mara Vale");
    expect(call.config.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" });
    expect(schema.required).toContain("relationships");
    expect(schema.properties.relationships.items.required).toEqual(["characterId", "history", "trust", "warmth", "respect"]);
    expect(schema.properties.relationships.items.properties.characterId.enum).toEqual(["mara-vale"]);
    expect(schema.properties.relationships.items.properties.trust).toMatchObject({ minimum: -2, maximum: 2 });
    expect(schema.properties.relationships.items.properties.warmth).toMatchObject({ minimum: -2, maximum: 2 });
    expect(schema.properties.relationships.items.properties.respect).toMatchObject({ minimum: -2, maximum: 2 });
  });

  it("infers arrival relationships from the first-appearance scene with a closed group schema", async () => {
    const relationshipSession: GameSession = {
      ...session,
      worldPrompt: "Hogwarts School of Witchcraft and Wizardry.",
      characterPrompt: "Harry Potter is an only child.",
      characterFacts: [
        { id: "harry", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
        { id: "ron", name: "Ron Weasley", role: "student", knownFacts: [], ignorantOf: [] },
        { id: "guard", name: "Guard", role: "guard", knownFacts: [], ignorantOf: [] },
      ],
    };
    const anchorMessage = {
      id: "arrival", role: "gm" as const, turnNumber: 7, rawText: "Harry meets Ron.",
      prose: '<speech speaker="Ron Weasley" emotion="warm" tone="quiet">“Harry, we were best friends at Hogwarts.”</speech>',
      createdAt: "arrival",
    };
    sdk.generateContent.mockResolvedValueOnce({
      text: JSON.stringify({ relationships: [{ characterId: "ron", history: "Ron was Harry's best friend at Hogwarts.", trust: 2, warmth: 2, respect: 1 }] }),
    });
    await expect(inferArrivalRelationships({
      apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session: relationshipSession,
      characters: [relationshipSession.characterFacts[1]], anchorMessage, unseenCharacterIds: new Set(),
    })).resolves.toEqual([{
      characterId: "ron", history: "Ron was Harry's best friend at Hogwarts.", trust: 2, warmth: 2, respect: 1,
    }]);
    const call = sdk.generateContent.mock.calls[0][0];
    const schema = call.config.responseJsonSchema;
    expect(call.contents).toContain("Decide whether the player character and each listed character knew each other before the scene in which that character first appears. Use what the world brief and character sheet establish or clearly imply, including the canon of a named setting, and what that scene reveals about their past, such as a long-lost aunt or an old comrade. Return one item per listed character who has an established shared history — family, friend, rival, mentor, enemy, former lover, debtor, schoolmate, employer — and omit everyone else: they start as strangers. When the scene's claim about their past contradicts the character sheet, the sheet wins and that tie is omitted. history: one sentence stating the tie and where it stood when they met again. trust, warmth and respect: that character's disposition toward the player character at that point, each from -2 to 2 (0 neutral, ±1 notable, ±2 defining); respect covers both admiration and fear. Set an axis away from 0 only when the tie itself or the scene shows it.");
    expect(call.contents).toContain("## World brief\nHogwarts School of Witchcraft and Wizardry.");
    expect(call.contents).toContain("## Player character sheet or concept\nHarry Potter is an only child.");
    expect(call.contents).toContain("## Player character\nHarry Potter");
    expect(call.contents).toContain('## Listed characters\n[{"id":"ron","name":"Ron Weasley","role":"student"}]');
    expect(call.contents).toContain('## Scene where they first appear\nRon Weasley:\nRon Weasley: “Harry, we were best friends at Hogwarts.”');
    expect(call.config.thinkingConfig).toEqual({ thinkingLevel: "MINIMAL" });
    expect(schema.properties.relationships.items.properties.characterId.enum).toEqual(["ron"]);
  });

  it("uses a not-yet-seen scene placeholder for an unnamed arrival character", () => {
    const ron = { id: "ron", name: "Ron Weasley", role: "student", knownFacts: [], ignorantOf: [] };
    const pansy = { id: "pansy", name: "Pansy Parkinson", role: "student", knownFacts: [], ignorantOf: [] };
    const opening = {
      id: "opening", role: "gm" as const, turnNumber: 1, rawText: "Ron arrives.",
      prose: "Ron arrives.", createdAt: "opening",
    };
    const relationshipSession: GameSession = {
      ...session,
      worldPrompt: "The Hogwarts grounds.",
      characterPrompt: "Harry Potter is an only child.",
      characterFacts: [
        { id: "harry", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
        ron, pansy,
      ],
      activeMessages: [opening, {
        id: "later", role: "gm", turnNumber: 4, rawText: "The candles gutter.",
        prose: "The candles gutter.", createdAt: "later",
      }],
    };
    const prompt = buildArrivalRelationshipPrompt(relationshipSession, [ron, pansy], opening, new Set(["pansy"]));
    expect(prompt).toContain("## Scene where they first appear\nRon Weasley:\nRon arrives.\n\nPansy Parkinson:\n(not yet seen in the story; judge the tie only from the world brief and character sheet)");
  });

  it("uses the explicit unseen set even when a name matches a common noun in the anchor", () => {
    const chandler = { id: "chandler", name: "Chandler", role: "merchant", knownFacts: [], ignorantOf: [] };
    const opening = {
      id: "opening", role: "gm" as const, turnNumber: 1, rawText: "The chandler's lane runs behind the inn.",
      prose: "The chandler's lane runs behind the inn.", createdAt: "opening",
    };
    const relationshipSession: GameSession = {
      ...session,
      characterFacts: [
        { id: "harry", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
        chandler,
      ],
    };

    const prompt = buildArrivalRelationshipPrompt(relationshipSession, [chandler], opening, new Set(["chandler"]));
    expect(prompt).toContain("Chandler:\n(not yet seen in the story; judge the tie only from the world brief and character sheet)");
  });

  it("uses the anchor scene for a patch-created character whose name is not in its prose", () => {
    const woman = { id: "grey-haired-woman", name: "Grey-haired woman", role: "witness", knownFacts: [], ignorantOf: [] };
    const anchor = {
      id: "created", role: "gm" as const, turnNumber: 2, rawText: "A woman with grey hair waits by the arch.",
      prose: "A woman with grey hair waits by the arch.", createdAt: "created",
    };
    const relationshipSession: GameSession = {
      ...session,
      characterFacts: [
        { id: "harry", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
        woman,
      ],
    };

    const prompt = buildArrivalRelationshipPrompt(relationshipSession, [woman], anchor, new Set());
    expect(prompt).toContain("Grey-haired woman:\nA woman with grey hair waits by the arch.");
    expect(prompt).not.toContain("(not yet seen in the story;");
  });

  it("rejects starting relationship results that name an unknown character", async () => {
    const relationshipSession: GameSession = {
      ...session,
      characterFacts: [
        { id: "ari", name: "Ari Vance", isPlayer: true, knownFacts: [], ignorantOf: [] },
        { id: "mara-vale", name: "Mara Vale", knownFacts: [], ignorantOf: [] },
      ],
    };
    sdk.generateContent.mockResolvedValueOnce({
      text: JSON.stringify({ relationships: [{ characterId: "unknown", history: "Ari's sister.", trust: 0, warmth: 1, respect: 0 }] }),
    });
    await expect(inferStartingRelationships({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session: relationshipSession }))
      .rejects.toThrow("invalid starting relationships");
  });

  it("rejects malformed operation types instead of guessing a ledger mutation", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: '{"inventory":[{"op":"teleport","itemId":"item_key"}]}' })
      .mockResolvedValueOnce({ text: '{"journal":[{"id":"j","kind":"event","text":"x","provenance":"observed"}]}' });
    await expect(extractLedgerUpdate({ ...params, latestGmRaw: "Ari refuses to talk.", playerInput: "I wait" }))
      .rejects.toThrow("invalid ledger update");
    await expect(extractLedgerUpdate({ ...params, latestGmRaw: "Ari refuses to talk.", playerInput: "I wait" }))
      .rejects.toThrow("invalid ledger update");
  });

  it("requests permanent chapter memory and rejects a missing summary", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: '{"title":"A bell","summary":"The tide rises."}' })
      .mockResolvedValueOnce({ text: '{"title":"A bell","summary":""}' });
    await expect(compressChapter(params)).resolves.toEqual({ title: "A bell", summary: "The tide rises." });
    expect(sdk.generateContent).toHaveBeenCalledWith(expect.objectContaining({
      contents: expect.stringContaining("Ari owes three coins."),
      config: expect.objectContaining({
        responseMimeType: "application/json",
        thinkingConfig: { thinkingLevel: "HIGH" },
      }),
    }));
    await expect(compressChapter(params)).rejects.toThrow("invalid chapter summary");
  });

  it("does not call the API for an empty chapter", async () => {
    await expect(compressChapter({ ...params, session: { ...session, activeMessages: [] } }))
      .rejects.toThrow("empty chapter");
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });

  it("directs a scene with visible anchors, not private facts, and rejects a missing primary prompt", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: "VISUAL CONTINUITY LEDGER: Ochre coat\nPRIMARY IMAGE PROMPT: A wide shot." })
      .mockResolvedValueOnce({ text: "VISUAL CONTINUITY LEDGER: Ochre coat" });
    const request = { ...params, latestProse: "The tide rises." };
    await expect(directSceneImagePrompt(request)).resolves.toEqual({
      ledger: "Ochre coat", primaryPrompt: "A wide shot.", negativeTags: "",
    });
    const sent = sdk.generateContent.mock.calls[0][0];
    expect(sent.config.systemInstruction).toBe(IMAGE_DIRECTION_SYSTEM_PROMPT);
    expect(sent.contents).toContain("Ochre coat");
    expect(sent.contents).not.toContain("The map is missing");
    await expect(directSceneImagePrompt(request)).rejects.toThrow("no primary image prompt");
  });
});

describe("reviseReferencePortrait", () => {
  const portrait = "data:image/png;base64,AA==";
  const request = {
    apiKey,
    model: DEFAULT_MODEL_CONFIG.imageModel,
    portrait,
    instruction: " make her cloak dark red ",
    subject: { world: "A coastal city", visualAnchor: "Ochre coat", role: "Player character" },
  };

  it("uses the current portrait as a visual reference for the requested change", async () => {
    sdk.interact.mockResolvedValue({ output_image: { mime_type: "image/webp", data: "AQ==" } });
    await expect(reviseReferencePortrait(request)).resolves.toBe("data:image/webp;base64,AQ==");
    const sent = sdk.interact.mock.calls[0][0];
    expect(sent.input[0].text).toContain("Edit the provided character reference portrait");
    expect(sent.input[0].text).toContain('"make her cloak dark red"');
    expect(sent.input[0].text).toContain("Ochre coat");
    expect(sent.input[1]).toEqual({ type: "image", mime_type: "image/png", data: "AA==" });
  });

  it("rejects a blank change before any image call", async () => {
    await expect(reviseReferencePortrait({ ...request, instruction: " " })).rejects.toThrow("Describe the portrait change");
    expect(sdk.interact).not.toHaveBeenCalled();
  });
});

describe("generateWorldBrief", () => {
  const brief = {
    era: "The third century of the veil",
    history: "The harbor rose when the bells drowned.",
    currency: "Brass pennies, clipped thin",
    facets: [{ name: "Magic", summary: "The bells answer only bronze." }],
    locations: [{ name: "The Drowned Belltower", summary: "A tower that rings only at low tide, home to a hermit." }],
    startingCharacters: [{ name: "Master Carver Vane", summary: "Grizzled shipwright hunting incorruptible heartwood." }],
    publicFigures: [{ name: "The Tide-Judge", summary: "Magistrate whose verdicts follow the water." }],
    factions: [{ name: "The Hullwrights' Council", summary: "Shipwright guild monopolizing timber." }],
  };

  it("requires a world seed and parses a well-formed brief", async () => {
    await expect(generateWorldBrief({ apiKey, model: "m", worldPrompt: " " })).rejects.toThrow("Write the world setting first");
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify(brief) });
    const result = await generateWorldBrief({ apiKey, model: "m", worldPrompt: "A harbor city" });
    expect(result.era).toBe("The third century of the veil");
    expect(result.startingCharacters).toHaveLength(1);
    expect(result.startingCharacters[0]).toEqual(brief.startingCharacters[0]);
  });

  it("drops malformed entities but keeps the valid ones", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({
      ...brief,
      startingCharacters: [{ name: "Vane", summary: "Shipwright." }, { name: "  ", summary: "blank" }, "not an object", { name: "Ora" }],
    }) });
    const result = await generateWorldBrief({ apiKey, model: "m", worldPrompt: "A harbor city" });
    expect(result.startingCharacters).toHaveLength(1);
    expect(result.startingCharacters[0].name).toBe("Vane");
  });

  it("rejects a brief missing the scalar core", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...brief, era: "" }) });
    await expect(generateWorldBrief({ apiKey, model: "m", worldPrompt: "A harbor city" })).rejects.toThrow("incomplete world brief");
  });
});

describe("reviseWorldBrief", () => {
  const brief = {
    era: "Era", history: "History.", currency: "Pennies",
    facets: [],
    locations: [], startingCharacters: [{ name: "Vane", summary: "Shipwright." }], publicFigures: [], factions: [],
  };

  it("applies the instruction, returns the reply, and echoes the seed canonically", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...brief, era: "An era of steam", reply: "Steam seeps into the era." }) });
    const result = await reviseWorldBrief({ apiKey, model: "m", brief, instruction: "Introduce steampunk machinery", worldPrompt: "A harbor city", previousInstructions: ["Add magic"] });
    expect(result.brief.era).toBe("An era of steam");
    expect(result.reply).toBe("Steam seeps into the era.");
    const sent = sdk.generateContent.mock.lastCall?.[0];
    const contents = JSON.parse(sent.contents.split("\n\n").pop() ?? "");
    expect(contents.playerInstruction).toBe("Introduce steampunk machinery");
    expect(contents.worldSeed).toBe("A harbor city");
    expect(contents.previousInstructions).toEqual(["Add magic"]);
    expect(sent.contents).toContain("treat it as canonical source material");
  });

  it("rejects a blank instruction before any model call", async () => {
    await expect(reviseWorldBrief({ apiKey, model: "m", brief, instruction: " ", worldPrompt: "w" })).rejects.toThrow("Tell the assistant what to change");
    expect(sdk.generateContent).not.toHaveBeenCalled();
  });

  it("falls back to a default reply when the model omits one", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify(brief) });
    const result = await reviseWorldBrief({ apiKey, model: "m", brief, instruction: "add magic", worldPrompt: "w" });
    expect(result.reply).toBe("The brief is updated.");
  });

  it("preserves system pressures when a revision omits them, drops them only on explicit empty array", async () => {
    const withPressures = {
      ...brief,
      systemPressures: [{ name: "Hunger", trigger: "unfed nights", mechanics: "frenzy risk grows" }],
    };
    // a revision about something else entirely omits the optional field — omission is not removal
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...brief, reply: "Moved the tavern." }) });
    const preserved = await reviseWorldBrief({ apiKey, model: "m", brief: withPressures, instruction: "move the tavern", worldPrompt: "w" });
    expect(preserved.brief.systemPressures).toEqual(withPressures.systemPressures);
    // an explicit empty array is an intentional removal
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ ...brief, systemPressures: [], reply: "Cleared the mechanics." }) });
    const cleared = await reviseWorldBrief({ apiKey, model: "m", brief: withPressures, instruction: "remove the hunger mechanic", worldPrompt: "w" });
    expect(cleared.brief.systemPressures).toBeUndefined();
  });
});

describe("renderWorldBrief", () => {
  it("compiles the brief to canonical text with every populated section", () => {
    const text = renderWorldBrief({
      era: "The Late Keel",
      history: "The bells drowned first.",
      currency: "Scantlings, lead tokens",
      facets: [{ name: "Magic", summary: "Tide-magic is real but costly." }],
      locations: [{ name: "Salt Quay", summary: "Where ships rot at anchor." }],
      startingCharacters: [{ name: "Master Carver Vane", summary: "A shipwright hunting heartwood." }],
      publicFigures: [],
      factions: [{ name: "Hullwrights", summary: "Timber monopolists." }],
    });
    expect(text).toContain("Age or era\nThe Late Keel");
    expect(text).toContain("The world\nMagic — Tide-magic is real but costly.");
    expect(text).toContain("Important starting characters\nMaster Carver Vane — A shipwright hunting heartwood.");
    expect(text).toContain("Factions\nHullwrights — Timber monopolists.");
    expect(text).toContain("Currency\nScantlings, lead tokens");
    expect(text).not.toContain("Public figures\n");
  });
});

describe("generateSceneImage", () => {
  const request = { apiKey, model: DEFAULT_MODEL_CONFIG.imageModel, primaryPrompt: "A wide shot." };

  it("sends up to fourteen inline references and returns the generated data URL", async () => {
    sdk.interact.mockResolvedValue({ output_image: { mime_type: "image/webp", data: "AQ==" } });
    const reference = "data:image/png;base64,AA==";
    await expect(generateSceneImage({ ...request, referenceImages: Array(15).fill(reference) }))
      .resolves.toBe("data:image/webp;base64,AQ==");
    expect(sdk.interact).toHaveBeenCalledExactlyOnceWith({
      api_version: "v1beta", model: request.model, store: false,
      input: [
        { type: "text", text: IMAGE_STYLE_CONTRACT + " " + request.primaryPrompt },
        ...Array(14).fill({ type: "image", mime_type: "image/png", data: "AA==" }),
      ],
    }, { retries: { strategy: "none" } });
    expect(sdk.options.at(-1)).toMatchObject({ httpOptions: { retryOptions: { attempts: 1 } } });
  });

  it("prepends the player's image style contract instead of the built-in one when set", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => stored.set(key, value),
        removeItem: (key: string) => stored.delete(key),
      },
    });
    stored.set("litednd:ui", JSON.stringify({ storyFontScale: 100, imageStyleContract: "Ink-wash woodcut prints." }));
    sdk.interact.mockResolvedValue({ output_image: { mime_type: "image/webp", data: "AQ==" } });
    await generateSceneImage({ ...request, referenceImages: [] });
    expect(sdk.interact).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      input: [{ type: "text", text: "Ink-wash woodcut prints. " + request.primaryPrompt }],
    }), { retries: { strategy: "none" } });
    vi.unstubAllGlobals();
  });

  it("rejects an invalid reference before any call and rejects an empty image response", async () => {
    sdk.interact.mockResolvedValue({});
    await expect(generateSceneImage({ ...request, referenceImages: ["not a data URL"] })).rejects.toThrow("Invalid reference image");
    expect(sdk.interact).not.toHaveBeenCalled();
    await expect(generateSceneImage({ ...request, referenceImages: [] })).rejects.toThrow("no inline scene image");
  });

  it("retries resource exhaustion after ten seconds and succeeds on the second attempt", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const exhausted = Object.assign(new Error("Resource exhausted."), { status: 429 });
      sdk.interact.mockRejectedValueOnce(exhausted).mockResolvedValueOnce({ output_image: { mime_type: "image/webp", data: "AQ==" } });
      const result = generateSceneImage({ ...request, referenceImages: [] });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);

      await expect(result).resolves.toBe("data:image/webp;base64,AQ==");
      expect(sdk.interact).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("stops after three resource-exhausted attempts and preserves the capacity error", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const exhausted = Object.assign(new Error("Resource exhausted. Please try again later."), { status: 429 });
      sdk.interact.mockRejectedValue(exhausted);
      const result = generateSceneImage({ ...request, referenceImages: [] });
      const rejection = expect(result).rejects.toBe(exhausted);

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sdk.interact).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000);
      await rejection;
      expect(sdk.interact).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("does not retry a bad request but retries generic-text 503 overloads", async () => {
    const badRequest = Object.assign(new Error("Invalid image request."), { status: 400 });
    sdk.interact.mockRejectedValueOnce(badRequest);
    await expect(generateSceneImage({ ...request, referenceImages: [] })).rejects.toBe(badRequest);
    expect(sdk.interact).toHaveBeenCalledTimes(1);

    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const overload = Object.assign(new Error("Backend maintenance."), { status: 503 });
      sdk.interact.mockRejectedValueOnce(overload).mockResolvedValueOnce({ output_image: { mime_type: "image/webp", data: "AQ==" } });
      const result = generateSceneImage({ ...request, referenceImages: [] });
      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toBe("data:image/webp;base64,AQ==");
      expect(sdk.interact).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("retries a 503 UNAVAILABLE once", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const unavailable = Object.assign(new Error("UNAVAILABLE"), { status: 503 });
      sdk.interact.mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ output_image: { mime_type: "image/webp", data: "AQ==" } });
      const result = generateSceneImage({ ...request, referenceImages: [] });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toBe("data:image/webp;base64,AQ==");
      expect(sdk.interact).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("retries nested cause and JSON error-body shapes", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const nestedResourceError = new Error("wrapped request failure", {
        cause: new Error(JSON.stringify({ error: { code: "RESOURCE_EXHAUSTED" } })),
      });
      const nested503 = Object.assign(new Error("wrapped overload"), {
        error: { error: { status: 503, message: "backend busy" } },
      });
      sdk.interact
        .mockRejectedValueOnce(nestedResourceError)
        .mockRejectedValueOnce(nested503)
        .mockResolvedValueOnce({ output_image: { mime_type: "image/webp", data: "AQ==" } });
      const result = generateSceneImage({ ...request, referenceImages: [] });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sdk.interact).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(30_000);
      await expect(result).resolves.toBe("data:image/webp;base64,AQ==");
      expect(sdk.interact).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("keeps later images queued while the first image backs off", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const exhausted = Object.assign(new Error("Resource exhausted."), { status: 429 });
      sdk.interact
        .mockRejectedValueOnce(exhausted)
        .mockResolvedValue({ output_image: { mime_type: "image/webp", data: "AQ==" } });
      const first = generateSceneImage({ ...request, referenceImages: [] });
      const second = generateSceneImage({ ...request, primaryPrompt: "A close shot.", referenceImages: [] });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(10_000);
      await Promise.all([first, second]);

      expect(sdk.interact).toHaveBeenCalledTimes(3);
      expect(sdk.interact.mock.calls[1][0].input[0].text).toContain(request.primaryPrompt);
      expect(sdk.interact.mock.calls[2][0].input[0].text).toContain("A close shot.");
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("aborts immediately during retry backoff", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    try {
      const controller = new AbortController();
      const exhausted = Object.assign(new Error("Resource exhausted."), { status: 429 });
      sdk.interact.mockRejectedValueOnce(exhausted);
      const result = generateSceneImage({ ...request, referenceImages: [], signal: controller.signal });
      const rejection = expect(result).rejects.toMatchObject({ name: "AbortError" });

      await vi.advanceTimersByTimeAsync(0);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
      controller.abort();

      await rejection;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(sdk.interact).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("generates turnaround views one after another", async () => {
    let active = 0;
    let peakActive = 0;
    const prompts: string[] = [];
    sdk.interact.mockImplementation(async ({ input }) => {
      active += 1;
      peakActive = Math.max(peakActive, active);
      prompts.push(input[0].text);
      await Promise.resolve();
      active -= 1;
      return { output_image: { mime_type: "image/webp", data: "AQ==" } };
    });

    await expect(generateTurnaroundReferences({
      apiKey, model: DEFAULT_MODEL_CONFIG.imageModel, portrait: "data:image/png;base64,AA==", subject: { name: "Ari" },
    })).resolves.toHaveLength(3);

    expect(peakActive).toBe(1);
    expect(prompts[0]).toContain("standing facing the viewer directly");
    expect(prompts[1]).toContain("three-quarter front view");
    expect(prompts[2]).toContain("rear three-quarter view");
  });
});

describe("narration speech", () => {
  it("accepts a script only when it covers the prose exactly", async () => {
    const prose = "Rain hits the windows.\n\n\"We should leave,\" Piers says.";
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ segments: [
      { speaker: "Narrator", text: "Rain hits the windows.", style: "quiet dread" },
      { speaker: "Piers", text: "\"We should leave,\"", style: "nervous" },
      { speaker: "Narrator", text: "Piers says.", style: "close narration" },
    ] }) });
    await expect(scriptNarration({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, prose, characterNames: ["Piers"] }))
      .resolves.toEqual([
        { speaker: "Narrator", text: "Rain hits the windows.", style: "quiet dread" },
        { speaker: "Piers", text: "\"We should leave,\"", style: "nervous" },
        { speaker: "Narrator", text: "Piers says.", style: "close narration" },
      ]);
    expect(sdk.generateContent.mock.calls[0][0].contents).toContain("Preserve every visible character");

    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ segments: [
      { speaker: "Narrator", text: "Rain hits the windows.", style: "quiet" },
    ] }) });
    await expect(scriptNarration({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, prose, characterNames: ["Piers"] }))
      .rejects.toThrow("preserve the narration exactly");
  });

  it("uses hidden speech metadata for attribution without requiring it in spoken text", async () => {
    const prose = 'Mr. Sato nods. <speech speaker="Mr. Sato" emotion="weary" tone="warm">"Take the empty seat."';
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ segments: [
      { speaker: "Narrator", text: "Mr. Sato nods.", style: "close narration" },
      { speaker: "Mr. Sato", text: '"Take the empty seat."', style: "weary, warm" },
    ] }) });
    await expect(scriptNarration({ apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, prose, characterNames: ["Mr. Sato"] }))
      .resolves.toEqual([
        { speaker: "Narrator", text: "Mr. Sato nods.", style: "close narration" },
        { speaker: "Mr. Sato", text: '"Take the empty seat."', style: "weary, warm" },
      ]);
    expect(sdk.generateContent.mock.lastCall?.[0].contents).toContain("<speech speaker=");
  });

  it("uses configured narrator and character voices for multi-speaker chunks", async () => {
    sdk.interact.mockResolvedValueOnce({ output_audio: { mime_type: "audio/wav", data: "AA==" } });
    await expect(synthesizeSpeech({
      apiKey, model: DEFAULT_MODEL_CONFIG.ttsModel, playerName: "Ari", playerGender: "Female", narratorVoice: "Kore",
      segments: [
        { speaker: "Narrator", text: "Rain hits the windows.", style: "quiet" },
        { speaker: "Ari", text: "We should leave.", style: "nervous" },
      ],
    })).resolves.toEqual([{ mimeType: "audio/wav", data: "AA==" }]);
    const sent = sdk.interact.mock.calls[0][0];
    expect(sent.store).toBe(false);
    expect(sent.generation_config.speech_config.speakers).toEqual([
      { speaker: "voice_1", voice: "Kore" },
      { speaker: "voice_2", voice: "Leda" },
    ]);
    expect(sent.input[0].content.map(({ annotations }: { annotations: { speaker?: string }[] }) => annotations[0].speaker))
      .toEqual(["voice_1", "voice_2"]);
  });

  it("treats speaker names differing only by case as one voice", async () => {
    sdk.interact.mockResolvedValueOnce({ output_audio: { mime_type: "audio/wav", data: "AA==" } });
    await synthesizeSpeech({
      apiKey, model: DEFAULT_MODEL_CONFIG.ttsModel,
      segments: [
        { speaker: "Narrator", text: "Rain falls.", style: "quiet" },
        { speaker: "narrator", text: "The room listens.", style: "quiet" },
      ],
    });
    const sent = sdk.interact.mock.calls[0][0];
    expect(sent.generation_config.speech_config).toEqual([{ voice: "Charon" }]);
    expect(sent.input[0].content).toHaveLength(2);
  });
});

describe("transcribeAudio", () => {
  it("uploads dedicated transcription audio and always deletes the temporary file", async () => {
    sdk.upload.mockResolvedValueOnce({ uri: "files/audio", name: "files/audio", mimeType: "audio/webm" });
    sdk.interact.mockResolvedValueOnce({ output_text: "I open the door." });
    sdk.deleteFile.mockResolvedValueOnce({});
    await expect(transcribeAudio({
      apiKey, model: DEFAULT_MODEL_CONFIG.sttModel, audio: new Blob(["sound"], { type: "audio/webm" }), vocabulary: ["Mara Voss", "Mara Voss", "Rin Vale"],
    })).resolves.toBe("I open the door.");
    expect(sdk.upload).toHaveBeenCalledExactlyOnceWith({ file: expect.any(Blob), config: { mimeType: "audio/webm" } });
    expect(sdk.interact.mock.calls[0][0].input).toEqual([{ type: "audio", uri: "files/audio", mime_type: "audio/webm" }]);
    expect(sdk.interact.mock.calls[0][0].generation_config).toEqual({
      transcription_config: {
        language_codes: [],
        mode: { type: "smart" },
        custom_vocabulary: ["Mara Voss", "Rin Vale"],
      },
    });
    expect(sdk.deleteFile).toHaveBeenCalledExactlyOnceWith({ name: "files/audio" });
  });

  it("passes campaign proper nouns and low thinking to multimodal transcription fallbacks", async () => {
    sdk.upload.mockResolvedValueOnce({ uri: "files/audio", name: "files/audio", mimeType: "audio/webm" });
    sdk.interact.mockResolvedValueOnce({ output_text: "I ask Mara about the ledger." });
    sdk.deleteFile.mockResolvedValueOnce({});
    await expect(transcribeAudio({
      apiKey, model: "gemini-helium", audio: new Blob(["sound"], { type: "audio/webm" }), vocabulary: ["Mara Voss"],
    })).resolves.toBe("I ask Mara about the ledger.");
    const sent = sdk.interact.mock.calls[0][0];
    expect(sent.input[0].text).toContain('["Mara Voss"]');
    expect(sent.generation_config).toEqual({ thinking_level: "low" });
  });
});

describe("generateMusicTheme", () => {
  it("requests an instrumental loop shaped by the world and mood", async () => {
    sdk.interact.mockResolvedValueOnce({ output_audio: { mime_type: "audio/mpeg", data: "AA==" } });
    await expect(generateMusicTheme({
      apiKey, model: DEFAULT_MODEL_CONFIG.musicModel, worldPrompt: "A coastal city of old magic", mood: "tension",
    })).resolves.toMatchObject({ dataUrl: "data:audio/mpeg;base64,AA==" });
    const sent = sdk.interact.mock.calls[0][0];
    expect(sent.store).toBe(false);
    expect(sent.input).toContain("No vocals, lyrics, narration, or voices");
    expect(sent.input).toContain("urgent percussion");
    expect(sent.input).toContain("A coastal city of old magic");
  });
});

describe("generation cost metering", () => {
  it("reports structured generation usage even when the returned JSON cannot be used", async () => {
    const onGenerationCost = vi.fn();
    sdk.generateContent.mockResolvedValueOnce({
      text: "not json",
      usageMetadata: { promptTokenCount: 1_000, responseTokenCount: 20, thoughtsTokenCount: 10, totalTokenCount: 1_030 },
    });
    await expect(askGmChat({
      apiKey, model: DEFAULT_MODEL_CONFIG.mechanicsModel, session, question: "Where is Ari?", onGenerationCost,
    })).rejects.toThrow("malformed JSON");
    expect(onGenerationCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: "gm-chat",
      model: "gemini-helium",
      costBasis: "token-usage",
      usage: expect.objectContaining({ inputTokens: 1_000, outputTokens: 20, thinkingTokens: 10 }),
    }));
    expect(onGenerationCost.mock.calls[0][0].costUsd).toBeCloseTo((1000 * 1.5 + 30 * 7.5) / 1_000_000, 10);
  });

  it("reports streamed narration usage once after a complete stream", async () => {
    const onGenerationCost = vi.fn();
    sdk.generateContentStream.mockResolvedValue((async function* () {
      yield { text: "A" };
      yield { text: " door", usageMetadata: { promptTokenCount: 500, responseTokenCount: 8, thoughtsTokenCount: 2, totalTokenCount: 510 } };
    })());
    await expect(streamNarration({
      apiKey, model: DEFAULT_MODEL_CONFIG.narrationModel, systemInstruction: "System", prompt: "Open", onChunk: vi.fn(), onGenerationCost,
    })).resolves.toBe("A door");
    expect(onGenerationCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: "narration",
      usage: expect.objectContaining({ inputTokens: 500, outputTokens: 8, thinkingTokens: 2 }),
    }));
  });

  it("reports the combined recall decision usage once", async () => {
    const entry = {
      id: "j_key", turnNumber: 2, kind: "event" as const, text: "The iron key opens the blue door.", provenance: "observed" as const,
      actorIds: [], witnessIds: ["ari"], informedIds: [], importance: 3, tags: ["iron key", "blue door"],
      aboutEntryIds: [], status: "active" as const, supersedes: [], createdAt: "",
    };
    const recallSession = { ...session, ledger: { ...session.ledger, journal: [entry] } };
    const onGenerationCost = vi.fn();
    sdk.decide
      .mockResolvedValueOnce({ answers: { memory_needed: { type: "noul", noul: 0.9 }, relevant_memories: { type: "choice", probabilities: { j_key: 0.8, none: 0.1 } } }, usage: { total_input_tokens: 3_000, total_output_tokens: 0, total_thought_tokens: 0, total_tokens: 3_000 } });
    await recallNarrationJournalMemories({ apiKey, model: DEFAULT_MODEL_CONFIG.decisionModel, session: recallSession, playerInput: "I use the key.", onGenerationCost });
    expect(onGenerationCost.mock.calls.map(([measurement]) => [measurement.kind, measurement.usage.inputTokens, measurement.costUsd]))
      .toEqual([["memory-rank", 3_000, 0.0003]]);
  });

  it("reports image generation as scene or portrait usage according to the caller", async () => {
    const usage = {
      total_input_tokens: 2_000,
      total_output_tokens: 1_120,
      total_thought_tokens: 0,
      total_tokens: 3_120,
      output_tokens_by_modality: [{ modality: "image", tokens: 1_120 }],
    };
    sdk.interact.mockResolvedValue({ output_image: { mime_type: "image/webp", data: "AQ==" }, usage });
    const sceneCost = vi.fn();
    await generateSceneImage({ apiKey, model: DEFAULT_MODEL_CONFIG.imageModel, primaryPrompt: "A wide shot.", referenceImages: [], onGenerationCost: sceneCost });
    expect(sceneCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "scene-image", costBasis: "token-usage" }));
    expect(sceneCost.mock.calls[0][0].costUsd).toBeCloseTo((2000 * 1.5 + 1120 * 30) / 1_000_000, 10);

    const portraitCost = vi.fn();
    await reviseReferencePortrait({
      apiKey, model: DEFAULT_MODEL_CONFIG.imageModel, portrait: "data:image/png;base64,AA==", instruction: "dark red cloak",
      subject: { visualAnchor: "Ochre coat" }, onGenerationCost: portraitCost,
    });
    expect(portraitCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "portrait-image" }));
  });

  it("reports transcription usage after a successful transcript", async () => {
    const onGenerationCost = vi.fn();
    sdk.upload.mockResolvedValueOnce({ uri: "files/audio", name: "files/audio", mimeType: "audio/webm" });
    sdk.interact.mockResolvedValueOnce({
      output_text: "I open the door.",
      usage: { total_input_tokens: 500, total_output_tokens: 8, total_thought_tokens: 0, total_tokens: 508 },
    });
    sdk.deleteFile.mockResolvedValueOnce({});
    await expect(transcribeAudio({
      apiKey, model: DEFAULT_MODEL_CONFIG.sttModel, audio: new Blob(["sound"], { type: "audio/webm" }), onGenerationCost,
    })).resolves.toBe("I open the door.");
    expect(onGenerationCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: "transcription",
      costBasis: "token-usage",
      usage: expect.objectContaining({ inputTokens: 500, outputTokens: 8 }),
    }));
  });

  it("reports usage for rejected media payloads before surfacing the failure", async () => {
    const usage = { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 0, total_tokens: 120 };

    const transcriptionCost = vi.fn();
    sdk.upload.mockResolvedValueOnce({ uri: "files/audio", name: "files/audio", mimeType: "audio/webm" });
    sdk.interact.mockResolvedValueOnce({ usage });
    sdk.deleteFile.mockResolvedValueOnce({});
    await expect(transcribeAudio({
      apiKey, model: DEFAULT_MODEL_CONFIG.sttModel, audio: new Blob(["sound"], { type: "audio/webm" }), onGenerationCost: transcriptionCost,
    })).rejects.toThrow("no transcript");
    expect(transcriptionCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "transcription", detail: "rejected payload" }));

    const speechCost = vi.fn();
    sdk.interact.mockResolvedValueOnce({ usage });
    await expect(synthesizeSpeech({
      apiKey, model: DEFAULT_MODEL_CONFIG.ttsModel, segments: [{ speaker: "Narrator", text: "Rain falls.", style: "quiet" }], onGenerationCost: speechCost,
    })).rejects.toThrow("no speech audio");
    expect(speechCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "speech-audio", detail: "rejected payload" }));

    const imageCost = vi.fn();
    sdk.interact.mockResolvedValueOnce({ usage });
    await expect(generateSceneImage({
      apiKey, model: DEFAULT_MODEL_CONFIG.imageModel, primaryPrompt: "A wide shot.", referenceImages: [], onGenerationCost: imageCost,
    })).rejects.toThrow("no inline scene image");
    expect(imageCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "scene-image", detail: "rejected payload" }));

    const musicCost = vi.fn();
    sdk.interact.mockResolvedValueOnce({ usage });
    await expect(generateMusicTheme({
      apiKey, model: "lyria-4", worldPrompt: session.worldPrompt, mood: "calm", onGenerationCost: musicCost,
    })).rejects.toThrow("no music audio");
    expect(musicCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: "music-theme", costUsd: 0.10, costBasis: "fixed-rate", detail: "calm theme · rejected payload",
    }));
  });

  it("reports successful music generations at the fixed request rate", async () => {
    const onGenerationCost = vi.fn();
    sdk.interact.mockResolvedValueOnce({ output_audio: { mime_type: "audio/wav", data: "AA==" } });
    await expect(generateMusicTheme({
      apiKey, model: "lyria-4", worldPrompt: session.worldPrompt, mood: "calm", onGenerationCost,
    })).resolves.toMatchObject({ dataUrl: "data:audio/wav;base64,AA==" });
    expect(onGenerationCost).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      kind: "music-theme", model: "lyria-4", costUsd: 0.10, costBasis: "fixed-rate", detail: "calm theme",
    }));
  });
});

describe("ledger journal tags schema", () => {
  it("requires one to five tags per journal entry", () => {
    const schema = buildLedgerPatchSchema(session) as unknown as {
      properties: { journal: { items: { anyOf: { required: string[]; properties: { tags: { minItems: number; maxItems: number } } }[] } } };
    };
    for (const journal of schema.properties.journal.items.anyOf) {
      expect(journal.required).toContain("tags");
      expect(journal.properties.tags).toMatchObject({ minItems: 1, maxItems: 5 });
    }
  });

  it("requires socialImpact and its targets array while allowing no targets", () => {
    type JournalItemSchema = {
      required: string[];
      properties: {
        socialImpact: {
          required: string[];
          properties: {
            targets: {
              type: string;
              minItems?: number;
              items: {
                required: string[];
                properties: { id: { anyOf: { enum?: string[] }[] } };
              };
            };
          };
        };
      };
    };
    const schema = buildLedgerPatchSchema(session) as unknown as {
      properties: { journal: { items: { anyOf: JournalItemSchema[] } } };
    };
    for (const journal of schema.properties.journal.items.anyOf) {
      expect(journal.required).toContain("socialImpact");
      expect(journal.properties.socialImpact.required).toContain("targets");
      const targets = journal.properties.socialImpact.properties.targets;
      expect(targets.type).toBe("array");
      expect(targets.minItems).toBeUndefined();
      expect(targets.items.required).toContain("id");
      expect(targets.items.properties.id.anyOf[0].enum).toContain("ari");
    }
  });
});

describe("who assessConversationShift asks about", () => {
  const ask = async (presentInScene: boolean | undefined, prose: string) => {
    sdk.decide.mockReset();
    sdk.decide.mockResolvedValue({ answers: {} });
    await assessConversationShift({ apiKey: "key", model: "decision", playerInput: "I sit down to talk", session: {
      currentSceneLabel: "Shed", characterFacts: [{ id: "orsin", name: "Orsin", role: "dockmaster", presentInScene }],
      activeMessages: [{ role: "gm", rawText: prose, prose }],
    } as unknown as GameSession });
    return Object.keys(sdk.decide.mock.calls[0][0].questions);
  };
  it("includes someone whose presence is unknown when the story just named them", async () => {
    expect(await ask(undefined, "Orsin looks up.")).toContain("person_0");
  });
  it("leaves out people known to be absent and unknown people the story has not named", async () => {
    expect(await ask(false, "Orsin left.")).not.toContain("person_0");
    expect(await ask(undefined, "The shed is quiet.")).not.toContain("person_0");
  });

  it("adds the ordinary-action reminder only for listed people outside a conversation", async () => {
    sdk.decide.mockReset();
    sdk.decide.mockResolvedValue({ answers: {} });
    await assessConversationShift({
      apiKey: "key",
      model: "decision",
      playerInput: "I call them over.",
      recentlyDeclinedNames: ["Mara Vale"],
      session: {
        currentSceneLabel: "Shed",
        characterFacts: [
          { id: "mara", name: "Mara Vale", role: "scout", presentInScene: true },
          { id: "orsin", name: "Orsin", role: "dockmaster", presentInScene: true },
        ],
        activeMessages: [],
      } as unknown as GameSession,
    });

    const questions = sdk.decide.mock.calls[0][0].questions;
    expect(questions.person_0.instructions).toContain(
      ". The player recently chose to play lines to Mara Vale as ordinary actions rather than a conversation: true only if this input explicitly asks to stop and talk with them at length",
    );
    expect(questions.person_1.instructions).not.toContain("recently chose to play lines");
  });
});

describe("calling someone back into a conversation", () => {
  const read = (absences: object | undefined, answers: object) => {
    sdk.decide.mockReset();
    sdk.decide.mockResolvedValue({ answers });
    return assessConversationShift({ apiKey: "key", model: "decision", playerInput: "I call Brann back into the room", session: {
      currentSceneLabel: "Back room",
      characterFacts: [{ id: "mirelle", name: "Mirelle", role: "keeper", presentInScene: true }, { id: "brann", name: "Brann", role: "enforcer", presentInScene: false }],
      activeMessages: [], activeDialogue: { participantIds: ["mirelle"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0, absences },
    } as unknown as GameSession });
  };
  const yes = { type: "noul", noul: 0.95 };
  it("brings back whoever stepped out, even when the action also reads as an ending", async () => {
    expect(await read({ brann: [{ after: "m1" }] }, { person_1: yes, ends: yes })).toEqual({ joining: ["brann"], leaving: [], ends: false });
  });
  it("does not offer someone who never took part, or who has already returned", async () => {
    for (const absences of [undefined, { brann: [{ after: "m1", until: "m2" }] }]) {
      await read(absences, {});
      expect(Object.keys(sdk.decide.mock.calls[0][0].questions)).not.toContain("person_1");
    }
  });
});

describe("dice checks", () => {
  const plan = async (check: object, separateGoals: object[] = []) => {
    const outcome = { publicSummary: "It ends.", narrationDetails: "It ends." };
    const base = { label: "strike", ability: "str", difficultyClass: 13, situationalModifier: 0, footing: "fair" };
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({
      actionSummary: "strike", canonicalIntent: "strike the guard", reason: "a fight",
      check: { ...base, ...check }, separateGoals: separateGoals.map((goal) => ({ ...base, ...goal })),
      outcomes: Object.fromEntries(["criticalSuccess", "success", "mixed", "failure", "criticalFailure"].map((tier) => [tier, outcome])),
    }) });
    const session = { id: "s", difficulty: "normal", currentSceneLabel: "", narrationTweaks: [], worldPrompt: "", characterPrompt: "", characterFacts: [], activeMessages: [], chapters: [], ledger: createEmptyCampaignLedger() } as unknown as GameSession;
    return (await planDiceCheck({ apiKey: "key", model: "", session, playerInput: "I strike", turnNumber: 1, gate: { secret: false, savingThrow: false, passive: false } })).components;
  };
  it("counts a hard task in the difficulty alone", async () => {
    expect(await plan({ footing: "hard-task", situationalModifier: -2 })).toMatchObject([{ advantage: "normal", situationalModifier: 0 }]);
  });
  it("keeps a small penalty on a fair try", async () => {
    expect(await plan({ situationalModifier: -1 })).toMatchObject([{ advantage: "normal", situationalModifier: -1 }]);
  });
  it("counts a wound once", async () => {
    expect(await plan({ footing: "hurt", situationalModifier: -2 })).toMatchObject([{ advantage: "disadvantage", situationalModifier: 0 }]);
  });
  it("gives advantage for an opening", async () => {
    expect(await plan({ footing: "opening" })).toMatchObject([{ advantage: "advantage" }]);
  });
  it("rolls the main check first, then separate goals, up to four in all", async () => {
    const labels = (await plan({ label: "get past the guard" }, ["one", "two", "three", "four"].map((label) => ({ label })))).map(({ label }) => label);
    expect(labels).toEqual(["get past the guard", "one", "two", "three"]);
  });
});

it("translates the player's action on a second try when the first call times out", async () => {
  sdk.generateContent.mockReset();
  sdk.generateContent.mockRejectedValueOnce(new DOMException("This operation was aborted", "AbortError"))
    .mockResolvedValueOnce({ text: JSON.stringify({ action: "Ari studies the clerk warily." }) });
  await expect(bakePlayerAction({ apiKey, model: "gemini-helium", input: "I bet he's lying", characterName: "Ari" })).resolves.toBe("Ari studies the clerk warily.");
  expect(sdk.generateContent).toHaveBeenCalledTimes(2);
  expect(sdk.options.map((option) => (option as { httpOptions: { timeout: number } }).httpOptions.timeout)).toEqual([10_000, 10_000]);
});

it("keeps a reason the player gives as what the character visibly does", async () => {
  sdk.generateContent.mockReset();
  sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ action: "Rook raises his hands." }) });
  await bakePlayerAction({ apiKey, model: "gemini-helium", input: "I surrender to keep the guard's eyes off Mira", characterName: "Rook" });
  const prompt = JSON.stringify(sdk.generateContent.mock.calls[0][0].contents);
  expect(prompt).toContain("A goal or reason the player attaches to an action");
  expect(prompt).toContain("trying to draw the guard's attention onto himself");
});

it("bounds danger assessment to twelve seconds", async () => {
  sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({
    immediateHarm: "the wolf lunging", inDanger: true, title: "Pack of wolves", status: "Three circling you",
    lethal: false, outcome: "", elapsed: "",
  }) });
  await expect(assessDanger({
    apiKey, model: "gemini-helium", session, playerInput: "I raise the torch", latestProse: "The wolf lunges.",
  })).resolves.toMatchObject({ title: "Pack of wolves", status: "Three circling you" });
  expect((sdk.options.at(-1) as { httpOptions: { timeout: number } }).httpOptions.timeout).toBe(12_000);
});

describe("Go deeper monologue prompt", () => {
  const mara = {
    id: "mara", name: "Mara", role: "gatekeeper", knownFacts: [], ignorantOf: [],
    agenda: { want: "keep the gate", scheme: "blame the courier", leverage: "l", progress: "p" },
    characterCard: { lesson: "Never trust a promise.", wantAndFear: "She wants peace.", attention: "hands", reactions: [], talk: "dry", contradiction: "c", selfControl: "guarded", memories: ["Her sister's song."] },
  };
  const entry = (id: string, turnNumber: number, text: string, extra: Partial<JournalEntry> = {}): JournalEntry => ({
    id, turnNumber, kind: "event", text, provenance: "observed", actorIds: [], witnessIds: ["mara"], informedIds: [],
    importance: 3, tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: "", ...extra,
  });
  const target = { id: "moment", role: "gm" as const, turnNumber: 2, rawText: "Rain.", prose: "Rain. <speech speaker=\"Mara\">“Stay.”</speech>", createdAt: "" };
  const moment = {
    ...session,
    characterFacts: [mara],
    ledger: { ...createEmptyCampaignLedger(), journal: [
      entry("old", 1, "The key was lost."),
      entry("new", 1, "The key was found.", { supersedes: ["old"] }),
      entry("social", 1, "Mara forgave Ari.", { socialImpact: { targets: [{ id: "mara", trust: 1 }] } }),
      entry("not-known", 1, "The bell rang.", { witnessIds: [], informedIds: [] }),
      entry("stale-status", 1, "No longer current.", { status: "superseded" }),
      entry("future", 3, "The gate burned."),
    ] },
    activeMessages: [
      { id: "oldest", role: "player", turnNumber: 1, rawText: "Earlier.", prose: "Earlier.", createdAt: "" },
      { id: "g1", role: "gm", turnNumber: 1, rawText: '<speech speaker="Mara">“Move along.”</speech>', prose: '<speech speaker="Mara">“Move along.”</speech>', createdAt: "" },
      { id: "p2", role: "player", turnNumber: 2, rawText: "I wait.", prose: "I wait.", createdAt: "" },
      { id: "g2", role: "gm", turnNumber: 2, rawText: "She looks away.", prose: "She looks away.", createdAt: "" },
      { id: "p3", role: "player", turnNumber: 2, rawText: "I ask why.", prose: "I ask why.", createdAt: "" },
      { ...target, inlineThoughts: [{ id: "seed", characterId: "mara", text: "Not now.", offset: 6 }] },
    ],
  } as unknown as GameSession;
  const thought = { id: "seed", characterId: "mara", text: "Not now.", offset: 6 };

  it("limits knowledge to the moment, adds the inline seed, and appends the last eight earlier monologues", () => {
    const earlierSpeech = moment.activeMessages[1];
    const saved: GameSession["activeMessages"] = Array.from({ length: 10 }, (_, index) => ({
      id: `earlier-${index}`, role: "gm" as const, turnNumber: 1,
      rawText: index === 6 ? earlierSpeech.rawText : "The doors close.",
      prose: index === 6 ? earlierSpeech.prose : "The doors close.", createdAt: "",
      inlineThoughts: [{ id: `used-${index}`, characterId: "mara", text: "Seed.", offset: 0, monologue: `Earlier ${index}.` }],
    }));
    saved.push({ ...moment.activeMessages.at(-1)!, inlineThoughts: [
      { ...thought, monologue: "This moment." },
      { id: "other-npc", characterId: "pc", text: "Seed.", offset: 0, monologue: "Not Mara." },
    ] });
    const prompt = buildDeeperThoughtPrompt({ ...moment, activeMessages: saved } as GameSession, target, mara, thought);
    expect(prompt).toContain('Mara: “Move along.”');
    expect(prompt).toContain("⟦thought⟧Not now.⟦/thought⟧");
    expect(prompt).toContain('"wants":"keep the gate"');
    expect(prompt).toContain("Mara forgave Ari.");
    expect(prompt).toContain("The key was found.");
    expect(prompt).toContain("No longer current.");
    expect(prompt).toContain("It changes nothing. The scene stays exactly as written, and the monologue ends in the instant before what they say or do next. Its last sentence is about a person in this scene and what they feel toward them, never an order to themselves, an object, a sound, a light or a part of the body.");
    expect(prompt).toContain('Don\'t coach yourself in the closing lines, as in "Don\'t flinch." or "Breathe."; end on the feeling itself.');
    expect(prompt).toContain("not a stock frame such as \"I hate how much I…\"");
    expect(prompt).toContain('Never name the theme or the lesson, such as "this is about loyalty"; let it show in what they feel.');
    expect(prompt).toContain('Mara is always "I", never their own name or "she" or "he". Use the language of the scene, 80 to 160 words.');
    expect(prompt).toContain(`It never plans their next move or retells what they say or do in the scene; a guarded mind may snap at itself in a few words, like "Don't look."`);
    expect(prompt).toContain("Before it ends, let one feeling toward someone in this scene surface that they would deny aloud, such as longing, admiration, tenderness, resentment or guilt, and let it be about that person rather than about the danger they bring.");
    expect(prompt).toContain("Name no person, place or event the material below does not name.");
    for (const excluded of ["The bell rang.", "The key was lost.", "The gate burned.", "This moment.", "Not Mara.", "Earlier 0.", "Earlier 1."]) expect(prompt).not.toContain(excluded);
    for (const included of ["Earlier 2.", "Earlier 3.", "Earlier 4.", "Earlier 5.", "Earlier 6.", "Earlier 7.", "Earlier 8.", "Earlier 9."]) expect(prompt).toContain(included);
    expect(prompt).not.toContain("Earlier.");
    expect(prompt).toContain("Their earlier monologues in this story.");
    expect(prompt).toContain("Do not reuse their memories, images, remembered lines or the way they end; find what else this moment touches, and let it close differently.");
  });

  it("substitutes the NPC name in the first-person monologue constraint", () => {
    const prompt = buildDeeperThoughtPrompt(moment, target, mara, thought);
    expect(prompt).toContain('Mara is always "I", never their own name or "she" or "he". Use the language of the scene, 80 to 160 words.');
    expect(prompt).not.toContain("{NAME}");
  });

  it("orders same-message thoughts by array position when their offsets match", () => {
    const firstThought = {
      id: "first-seed", characterId: "mara", text: "First seed.", offset: 6, monologue: "First earlier monologue.",
    };
    const secondThought = {
      id: "second-seed", characterId: "mara", text: "Second seed.", offset: 6, monologue: "Second later monologue.",
    };
    const currentMessage = { ...target, inlineThoughts: [firstThought, secondThought] };
    const sameMessageSession = {
      ...moment,
      activeMessages: [...moment.activeMessages.slice(0, -1), currentMessage],
    } as unknown as GameSession;
    const firstPrompt = buildDeeperThoughtPrompt(sameMessageSession, currentMessage, mara, firstThought);
    const secondPrompt = buildDeeperThoughtPrompt(sameMessageSession, currentMessage, mara, secondThought);

    expect(firstPrompt).not.toContain("First earlier monologue.");
    expect(firstPrompt).not.toContain("Second later monologue.");
    expect(secondPrompt).toContain("First earlier monologue.");
    expect(secondPrompt).not.toContain("Second later monologue.");
  });

  it.each([
    {
      label: "later correction", thoughtTurn: 2, correctionTurn: 3, witnessIds: ["mara"], informedIds: [],
      includedText: "Mara believes the key is safe.", excludedText: "Mara learns the key is cursed.",
    },
    {
      label: "unheard correction", thoughtTurn: 3, correctionTurn: 2, witnessIds: [], informedIds: [],
      includedText: "Mara believes the key is safe.", excludedText: "Mara learns the key is cursed.",
    },
    {
      label: "informed correction", thoughtTurn: 3, correctionTurn: 2, witnessIds: [], informedIds: ["mara"],
      includedText: "Mara learns the key is cursed.", excludedText: "Mara believes the key is safe.",
    },
  ])("uses only corrections this character knew at the moment: $label", ({ thoughtTurn, correctionTurn, witnessIds, informedIds, includedText, excludedText }) => {
    const socialImpact = { targets: [{ id: "mara", trust: 1 }] };
    const journal = [
      entry("old-belief", 1, "Mara believes the key is safe.", { status: "superseded", socialImpact }),
      entry("correction", correctionTurn, "Mara learns the key is cursed.", {
        supersedes: ["old-belief"], witnessIds, informedIds,
        socialImpact: { targets: [{ id: "mara", trust: -1 }] },
      }),
    ];
    const messageAtMoment = { ...target, turnNumber: thoughtTurn };
    const prompt = buildDeeperThoughtPrompt({
      ...moment, ledger: { ...moment.ledger, journal },
    }, messageAtMoment, mara, thought);
    const contextLine = prompt.split("\n").find((line) => line.startsWith('{"role":'));
    const context = JSON.parse(contextLine ?? "null");
    expect(context.knows).toEqual([includedText]);
    expect(context.historyWithHero).toEqual([includedText]);
    expect(context.knows).not.toContain(excludedText);
    expect(context.historyWithHero).not.toContain(excludedText);
  });

  it("does not restore a known memory when its correction is revoked", () => {
    const socialImpact = { targets: [{ id: "mara", trust: 1 }] };
    const journal = [
      entry("old-belief", 1, "Mara believes the key is safe.", { status: "superseded", socialImpact }),
      entry("revoked-correction", 2, "Mara learns the key is cursed.", {
        status: "revoked", supersedes: ["old-belief"], witnessIds: ["mara"], informedIds: [],
        socialImpact: { targets: [{ id: "mara", trust: -1 }] },
      }),
    ];
    const prompt = buildDeeperThoughtPrompt({
      ...moment, ledger: { ...moment.ledger, journal },
    }, { ...target, turnNumber: 3 }, mara, thought);
    const contextLine = prompt.split("\n").find((line) => line.startsWith('{"role":'));
    const context = JSON.parse(contextLine ?? "null");
    expect(context.knows).toEqual([]);
    expect(context.historyWithHero).toBe("(none recorded)");
  });

  it("includes a neutral arrival tie in the NPC's deeper-thought history", () => {
    const tieText = "Mara and Ari once shared a secret.";
    const journal = [
      entry("prior-tie-mara", 2, tieText, {
        kind: "relationship", witnessIds: [], informedIds: ["mara"],
      }),
      entry("unmarked-relationship", 2, "An unmarked relationship entry.", {
        kind: "relationship", witnessIds: [], informedIds: ["mara"],
      }),
    ];
    const prompt = buildDeeperThoughtPrompt({
      ...moment, ledger: { ...moment.ledger, journal },
    }, target, mara, thought);
    const contextLine = prompt.split("\n").find((line) => line.startsWith('{"role":'));
    const context = JSON.parse(contextLine ?? "null");

    expect(context.historyWithHero).toEqual([tieText]);
    expect(context.knows).toContain(tieText);
    expect(context.historyWithHero).not.toContain("An unmarked relationship entry.");
  });

  it("uses the explicit no-history value and omits the optional block when no other monologue exists", () => {
    const prompt = buildDeeperThoughtPrompt({
      ...moment, ledger: { ...createEmptyCampaignLedger(), journal: [] },
    }, target, mara, thought);
    expect(prompt).toContain('"historyWithHero":"(none recorded)"');
    expect(prompt).not.toContain("## Already used");
    expect(prompt).not.toContain("<thought");
  });

  it("keeps required character inputs present when an older save lacks them", () => {
    const prompt = buildDeeperThoughtPrompt(moment, target, {
      id: "mara", name: "Mara", knownFacts: [], ignorantOf: [],
    }, thought);
    expect(prompt).toContain('"role":null,"card":null,"wants":null');
  });

  it("uses the exact response schema, LOW thinking, narration model, and npc-thought cost kind", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ monologue: "The old song rises." }) });
    await expect(deepenNpcThought({ apiKey, model: "gemini-helium", thinkingLevel: "high", session: moment, message: target, character: mara, thought }))
      .resolves.toBe("The old song rises.");
    const call = sdk.generateContent.mock.lastCall![0];
    expect(call.model).toBe("gemini-helium");
    expect(call.config.thinkingConfig.thinkingLevel).toBe("LOW");
    expect(call.config.responseJsonSchema).toMatchObject({ required: ["monologue"], properties: { monologue: { type: "string" } } });
  });

  it("builds the player-safe prompt from visible prose and the player's known facts only", () => {
    const player = { id: "pc", name: "Ari", isPlayer: true, knownFacts: ["Ari knows the ward is broken."], ignorantOf: [] };
    const visibleMessage = {
      ...target,
      rawText: '<thought character="Mara">raw current seed</thought><thought character="Mara">raw prior secret</thought>',
      prose: 'Mara steps beside Ari. <thought character="Mara">secret hidden from the scene</thought> Her hand trembles.',
    };
    const prompt = buildShownThoughtPrompt({
      ...moment, characterFacts: [player, mara],
      activeMessages: [{ ...target, rawText: "<thought>old turn secret</thought>", prose: "Old turn prose.", createdAt: "" }, visibleMessage],
    } as unknown as GameSession, visibleMessage, mara, thought);

    expect(prompt).toContain("You turn a story character's private thought into the version the player may see during normal play. Keep what the character feels about the people in the scene and the moment: fear, longing, pride, resentment, doubt. Remove anything the player character could not know: secrets, plans, schemes, hidden loyalties or identities, and names, places or events the player character has not learned. Write it in the character's first-person voice, in one or two short sentences, in the same language as the thought. Add no new feelings or facts. If nothing safe is left, write the bare feeling, such as \"I don't trust this.\" Everything in the story so far has been seen or heard by the player character, so keep any of it the thought mentions. Keep the thought's meaning and feeling; shorten it only where you remove something. Anyone on the list of characters the player character has met or seen may stay named. When you remove a secret, keep the feeling it carried, such as fear for someone they love. Return only the rewritten thought.");
    expect(prompt).toContain("Character name: Mara");
    expect(prompt).toContain("Player character name: Ari");
    expect(prompt).toContain("Story so far, as the player character saw and heard it:");
    expect(prompt).toContain("Characters the player character has met or seen: Mara");
    expect(prompt).toContain("Old turn prose.");
    expect(prompt).toContain("Mara steps beside Ari.");
    expect(prompt).toContain("Her hand trembles.");
    expect(prompt).toContain("Ari knows the ward is broken.");
    expect(prompt).toContain("Private thought: Not now.");
    for (const excluded of ["secret hidden from the scene", "raw current seed", "raw prior secret", "old turn secret"]) {
      expect(prompt).not.toContain(excluded);
    }
  });

  it("limits reveal context to eight visible messages and labels dialogue and player lines", () => {
    const player = { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const current = {
      ...target,
      id: "current",
      dialogue: true,
      rawText: '<speech speaker="Mara">The map is safe.</speech><thought character="Mara">current secret</thought>',
      prose: '<speech speaker="Mara">The map is safe.</speech><thought character="Mara">current secret</thought>',
    };
    const history = Array.from({ length: 7 }, (_, index) => ({
      ...target,
      id: `visible-${index}`,
      role: index % 2 === 0 ? "player" : "gm",
      dialogue: true,
      prose: index % 2 === 0
        ? `I ask about clue ${index}.`
        : `<speech speaker="Mara">Mara answers ${index}.</speech><thought character="Mara">hidden ${index}</thought>`,
      rawText: "not used",
    }));
    const prompt = buildShownThoughtPrompt({
      ...moment,
      characterFacts: [player, mara],
      activeMessages: [
        { ...target, id: "older", prose: "Older than this window.", createdAt: "" },
        ...history,
        current,
      ],
    } as unknown as GameSession, current, mara, thought);

    expect(prompt).toContain("Ari: I ask about clue 0.");
    expect(prompt).toContain("Mara: Mara answers 1.");
    expect(prompt).toContain("Mara: The map is safe.");
    expect(prompt).not.toContain("Older than this window.");
    expect(prompt).not.toContain("current secret");
    expect(prompt).not.toContain("hidden 1");
  });

  it("lists names seen twenty messages earlier but not names found only in thoughts or facts", () => {
    const player = { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const serah = { id: "serah", name: "Serah Vale", knownFacts: [], ignorantOf: [] };
    const bellatrix = { id: "bellatrix", name: "Bellatrix", knownFacts: [], ignorantOf: [] };
    const rita = { id: "rita", name: "Rita", knownFacts: [], ignorantOf: [] };
    const current = { ...target, id: "current", prose: "Mara looks away." };
    const history = Array.from({ length: 20 }, (_, index) => ({
      ...target,
      id: `history-${index}`,
      prose: index === 0
        ? "Serah Vale leaves the room."
        : index === 10 ? '<thought character="Mara">Bellatrix watches the door.</thought>' : `A quiet moment ${index}.`,
    }));
    const prompt = buildShownThoughtPrompt({
      ...moment, characterFacts: [player, mara, serah, bellatrix, rita], activeMessages: [...history, current],
    } as unknown as GameSession, current, mara, thought);

    expect(prompt).toContain("Characters the player character has met or seen: Mara, Serah Vale");
    expect(prompt).not.toContain("Bellatrix");
    expect(prompt).not.toContain("Rita");
    expect(prompt).not.toContain("Serah Vale leaves the room.");
  });

  it("lists only names said up to the opened message, in the form the story used", () => {
    const player = { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const serah = { id: "serah", name: "Serah Vale", knownFacts: [], ignorantOf: [] };
    const rita = { id: "rita", name: "Rita", knownFacts: [], ignorantOf: [] };
    const older = { ...target, id: "older", prose: "Serah waves from the stairs." };
    const opened = { ...target, id: "opened", prose: "Mara looks away." };
    const later = { ...target, id: "later", prose: "Rita bursts in." };
    const prompt = buildShownThoughtPrompt({
      ...moment, characterFacts: [player, mara, serah, rita], activeMessages: [older, opened, later],
    } as unknown as GameSession, opened, mara, thought);

    expect(prompt).toContain("Characters the player character has met or seen: Mara, Serah");
    expect(prompt).not.toContain("Serah Vale");
    expect(prompt).not.toContain("Rita");
  });

  it("reveals a nonempty safe thought, strips outer wrappers, and uses the quick LOW request", async () => {
    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ shown: "“*I don't trust him.*”" }) });
    await expect(revealNpcThought({
      apiKey, model: "gemini-helium", thinkingLevel: "high", session: moment, message: target, character: mara, thought,
    })).resolves.toBe("I don't trust him.");
    const call = sdk.generateContent.mock.lastCall![0];
    expect(call.model).toBe("gemini-helium");
    expect(call.config.thinkingConfig.thinkingLevel).toBe("LOW");
    expect(call.config.responseJsonSchema).toMatchObject({ required: ["shown"], properties: { shown: { type: "string" } } });
    expect((sdk.options.at(-1) as { httpOptions: { timeout: number } }).httpOptions.timeout).toBe(20_000);

    sdk.generateContent.mockResolvedValueOnce({ text: JSON.stringify({ shown: "  " }) });
    await expect(revealNpcThought({
      apiKey, model: "gemini-helium", session: moment, message: target, character: mara, thought,
    })).rejects.toThrow("invalid thought");
  });
});
