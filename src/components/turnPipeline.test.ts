import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyCampaignLedger, DEFAULT_MODEL_CONFIG, type GameSession } from "../lib/types";
import { deriveRelationship } from "../lib/relationships";
import { createCharacterMatcher } from "../lib/characterLinks";
import { stripDialogueMarkup } from "../lib/dialogue";
import { splitVoicedIntent } from "../lib/parser";
import { ownedImageIds } from "../lib/sessionImages";
import { drainQueuedGenerationCosts, flushQueuedGenerationCosts } from "../lib/generationCostQueue";
import { asksToEndChapter, buildEditedTurnSession, cancelDiceCheck, changeDialogueParticipants, closeConversationShift, commitDiceRoll, ensureIdentityCard, openConversationShift, prepareDiceForTurn, regenerateTurn, replaceTurnMemorySnapshots, rewriteEditedTurnMemory, runDialogueExchange, runTurn, turnRollbackBlockReason, confirmChapter, ensureCharacterPortrait, enterDialogue, exitDialogue, paintScene, generateCharacterTurnarounds, readTurnaroundGeneration, setCharacterPortrait, switchTurnVariant, deepenInlineThought, revealInlineThought, inferStartingRelationshipsInBackground, inferArrivalRelationshipsInBackground, turnaroundGenerationKey, subscribeTurnaroundGeneration, type SessionUpdate } from "./turnPipeline";
import type { DangerReading } from "../lib/types";
import { buildDialogueContext } from "../lib/prompts";
import { normalizePlayerMechanics, playerMechanics, rollDiceCheck, type DiceCheckPlan } from "../lib/dice";
import { driveSyncBusyStore } from "../lib/driveSyncBusy";
import { TURN_PROGRESS_LABELS } from "../lib/turnProgress";

const io = vi.hoisted(() => ({
  streamNarration: vi.fn(),
  classifyVectors: vi.fn(),
  bakePlayerAction: vi.fn(),
  summarizeConversation: vi.fn(),
  assessSceneVolatility: vi.fn(async () => false),
  recallNarrationJournalMemories: vi.fn(),
  evaluateTurnDecisions: vi.fn(),
  extractLedgerUpdate: vi.fn(),
  inferStartingRelationships: vi.fn(),
  inferArrivalRelationships: vi.fn(),
  generateIdentityCard: vi.fn(),
  deepenNpcThought: vi.fn(),
  revealNpcThought: vi.fn(),
  assessItemsChanged: vi.fn(),
  directSceneImagePrompt: vi.fn(),
  generateSceneImage: vi.fn(),
  generateReferencePortrait: vi.fn(),
  generateTurnaroundReferences: vi.fn(),
  compressChapter: vi.fn(),
  assessDanger: vi.fn<() => Promise<DangerReading | undefined>>(async () => undefined),
  assessDiceGate: vi.fn(),
  assessDialogueInterruption: vi.fn(),
  planDiceCheck: vi.fn(),
  assessChapterGrowth: vi.fn(),
  saveSceneImage: vi.fn(),
  loadSceneImage: vi.fn(),
  deleteSceneImages: vi.fn(),
  observePlayerPreference: vi.fn(async (_request: unknown) => null),
  loadUiConfig: vi.fn(() => ({})),
  loadPlayerProfile: vi.fn(),
  savePlayerProfile: vi.fn(),
}));

vi.mock("../lib/geminiClient", () => io);
vi.mock("../lib/storage", () => io);

function fixture() {
  let current: GameSession = {
    id: "s", title: "Fog", createdAt: "", updatedAt: "", worldPrompt: "Harbor",
    characterPrompt: "Courier", difficulty: "normal", chapters: [], activeMessages: [], characterFacts: [], ledger: createEmptyCampaignLedger(),
    visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null, turnCount: 0, recentSceneImageIds: [],
    gmChat: [], narrationTweaks: [],
  };
  const update: SessionUpdate = (transform) => {
    const next = transform(current);
    if (next) current = next;
    return next;
  };
  return { read: () => current, update };
}

const settings = { apiKey: "fixture-not-a-real-key", models: DEFAULT_MODEL_CONFIG };

beforeEach(() => {
  vi.resetAllMocks();
  driveSyncBusyStore.write(false);
  io.streamNarration.mockImplementation(async ({ onChunk }) => {
    onChunk("<gm_tick>private");
    onChunk("</gm_tick>Fog rolls in.");
    return "<gm_tick>private</gm_tick>Fog rolls in.";
  });
  io.classifyVectors.mockResolvedValue(null);
  io.recallNarrationJournalMemories.mockResolvedValue({ memories: [] });
  io.bakePlayerAction.mockImplementation(async ({ input }) => input);
  io.evaluateTurnDecisions.mockResolvedValue({ sceneChanged: false, chapterBoundary: false, isOocCompress: false });
  io.extractLedgerUpdate.mockResolvedValue({});
  io.inferStartingRelationships.mockResolvedValue([]);
  io.inferArrivalRelationships.mockResolvedValue([]);
  io.generateIdentityCard.mockResolvedValue({
    characterCard: { lesson: "l", wantAndFear: "w", attention: "a", reactions: [{ when: "teased", does: "ends the talk" }], talk: "short and dry", contradiction: "c", selfControl: "tight", memories: [] },
    agenda: { want: "protect the gate", scheme: "stall strangers", leverage: "the keys", progress: "watching" },
  });
  io.assessItemsChanged.mockResolvedValue(false);
  io.deleteSceneImages.mockResolvedValue(undefined);
  io.observePlayerPreference.mockResolvedValue(null);
  io.loadPlayerProfile.mockReturnValue({
    version: 1, customNarrators: [], activeNarratorId: "narrator-chronicler",
    notesByNarrator: {}, recommendations: [], updatedAt: "",
  });
});

it("keeps completed narration when Drive sync refuses its first commit", async () => {
  const { read, update: persist } = fixture();
  const update: SessionUpdate = (transform, options) => driveSyncBusyStore.read() ? null : persist(transform, options);
  const onProse = vi.fn();
  driveSyncBusyStore.write(true);
  const clearsBusy = setTimeout(() => driveSyncBusyStore.write(false), 0);

  try {
    await runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false, onProse, onFactsError: vi.fn(),
    });
    expect(read().activeMessages.find(({ role }) => role === "gm")?.prose).toBe("Fog rolls in.");
    expect(read().activeMessages.map(({ role }) => role)).toEqual(["player", "gm"]);
    expect(onProse).toHaveBeenCalledWith("Fog rolls in.");
    expect(io.streamNarration).toHaveBeenCalledTimes(1);
  } finally {
    clearTimeout(clearsBusy);
    driveSyncBusyStore.write(false);
  }
});

it("does not observe player preferences on turn eight", async () => {
  const { read, update } = fixture();
  update((session) => ({ ...session, turnCount: 7 }));

  await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });

  expect(read().turnCount).toBe(8);
  expect(io.observePlayerPreference).not.toHaveBeenCalled();
});

it("keeps parsed tags unknown until the classifier returns", async () => {
  const { read, update } = fixture();
  const raw = [
    "Fog rolls in.",
    "---",
    "POSSIBLE VECTORS:",
    "1. Courier asks Orsin who signed the pass [talk]",
    "2. Courier strikes the guard [danger]",
  ].join("\n");
  io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
    onChunk(raw);
    return raw;
  });

  await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });

  const gm = read().activeMessages.findLast(({ role }) => role === "gm");
  expect(gm).toMatchObject({
    vectors: ["Courier asks Orsin who signed the pass", "Courier strikes the guard"],
  });
  expect(gm?.vectorKinds).toBeUndefined();
});

it("writes asynchronous classifier results onto the saved GM message", async () => {
  const { read, update } = fixture();
  const raw = [
    "Fog rolls in.",
    "---",
    "POSSIBLE VECTORS:",
    "1. Courier asks Orsin who signed the pass",
    "2. Courier strikes the guard",
  ].join("\n");
  io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
    onChunk(raw);
    return raw;
  });
  io.classifyVectors.mockResolvedValueOnce(["talk", null]);

  await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
  await Promise.resolve();

  expect(read().activeMessages.findLast(({ role }) => role === "gm")?.vectorKinds).toEqual(["talk", null]);
});

it("ignores a late classification after regeneration and stores only the current variant result", async () => {
  const access = fixture();
  let finishOriginal!: (kinds: ("talk" | "danger" | null)[]) => void;
  io.classifyVectors.mockReturnValueOnce(new Promise((resolve) => { finishOriginal = resolve; }))
    .mockResolvedValueOnce(["danger"]);
  io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
    const raw = "The fog closes in.\n---\nPOSSIBLE VECTORS:\n1. Courier waits by the gate";
    onChunk(raw);
    return raw;
  });

  await runTurn({
    ...settings, session: access.read(), ...access, input: "I wait", opening: false,
    onProse: vi.fn(), onFactsError: vi.fn(),
  });
  const original = access.read().activeMessages.findLast(({ role }) => role === "gm")!;
  io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
    const raw = "The gate groans open.\n---\nPOSSIBLE VECTORS:\n1. Courier enters the gate";
    onChunk(raw);
    return raw;
  });

  await regenerateTurn({
    ...settings, session: access.read(), messageId: original.id, ...access,
    onProse: vi.fn(), onFactsError: vi.fn(),
  });
  await Promise.resolve();
  let current = access.read().activeMessages.findLast(({ role }) => role === "gm")!;
  expect(current.vectorKinds).toEqual(["danger"]);
  expect(current.variants?.[current.canonIndex ?? -1]?.vectorKinds).toEqual(["danger"]);

  finishOriginal(["talk"]);
  await Promise.resolve();
  await Promise.resolve();
  current = access.read().activeMessages.findLast(({ role }) => role === "gm")!;
  expect(current.vectorKinds).toEqual(["danger"]);
});

it("shows the Google-busy progress while narration is retrying", async () => {
  const access = fixture();
  const onProgress = vi.fn();
  const onRetry = vi.fn();
  io.streamNarration.mockImplementationOnce(async ({ onBusyRetry, onChunk }) => {
    onBusyRetry?.();
    onChunk("Fog rolls in.");
    return "Fog rolls in.";
  });

  await runTurn({
    ...settings, session: access.read(), ...access, input: "I wait", opening: false,
    onProse: vi.fn(), onFactsError: vi.fn(), onProgress, onRetry,
  });

  expect(onRetry).toHaveBeenCalledOnce();
  expect(onProgress).toHaveBeenCalledWith("busy");
  expect(TURN_PROGRESS_LABELS.busy).toBe("Google is busy, trying again…");
});

it("rejects a retry when Drive sync brings a newer story", async () => {
  const { read, update: persist } = fixture();
  const earlier = { id: "earlier-gm", role: "gm" as const, turnNumber: 1, rawText: "The gate is closed.", prose: "The gate is closed.", createdAt: "" };
  persist((current) => ({ ...current, turnCount: 1, activeMessages: [earlier] }));
  const syncedPlayer = { id: "synced-player", role: "player" as const, turnNumber: 2, rawText: "I open the gate.", prose: "I open the gate.", createdAt: "" };
  const syncedGm = { id: "synced-gm", role: "gm" as const, turnNumber: 2, rawText: "The gate swings open.", prose: "The gate swings open.", createdAt: "" };
  let refusals = 0;
  const update: SessionUpdate = (transform, options) => {
    if (driveSyncBusyStore.read()) {
      refusals += 1;
      if (refusals === 1) queueMicrotask(() => {
        persist((current) => ({ ...current, turnCount: 2, activeMessages: [...current.activeMessages, syncedPlayer, syncedGm] }));
        driveSyncBusyStore.write(false);
      });
      return null;
    }
    return persist(transform, options);
  };
  const originalMessages = [...read().activeMessages];
  const onProse = vi.fn();
  driveSyncBusyStore.write(true);

  try {
    await expect(runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false, onProse, onFactsError: vi.fn(),
    })).rejects.toMatchObject({
      name: "TurnCommitError",
      reason: "stale",
      message: "The story changed on another device while this turn was being written.",
    });
    expect(read().turnCount).toBe(2);
    expect(read().activeMessages).toEqual([...originalMessages, syncedPlayer, syncedGm]);
    expect(read().activeMessages.some(({ prose }) => prose === "Fog rolls in." || prose === "I wait")).toBe(false);
    expect(onProse).toHaveBeenCalledTimes(1);
    expect(io.streamNarration).toHaveBeenCalledTimes(1);
  } finally {
    driveSyncBusyStore.write(false);
  }
});

it("rechecks the story inside the retry updater", async () => {
  const { read, update: persist } = fixture();
  const earlier = { id: "earlier-gm", role: "gm" as const, turnNumber: 1, rawText: "The gate is closed.", prose: "The gate is closed.", createdAt: "" };
  persist((current) => ({ ...current, turnCount: 1, activeMessages: [earlier] }));
  const syncedPlayer = { id: "synced-player", role: "player" as const, turnNumber: 2, rawText: "I open the gate.", prose: "I open the gate.", createdAt: "" };
  const syncedGm = { id: "synced-gm", role: "gm" as const, turnNumber: 2, rawText: "The gate swings open.", prose: "The gate swings open.", createdAt: "" };
  let attempts = 0;
  const update: SessionUpdate = (transform, options) => {
    attempts += 1;
    if (attempts === 1) {
      queueMicrotask(() => driveSyncBusyStore.write(false));
      return null;
    }
    if (attempts === 2) {
      persist((current) => ({ ...current, turnCount: 2, activeMessages: [...current.activeMessages, syncedPlayer, syncedGm] }));
    }
    return persist(transform, options);
  };
  driveSyncBusyStore.write(true);

  try {
    await expect(runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn(),
    })).rejects.toMatchObject({ name: "TurnCommitError", reason: "stale" });
    expect(read().turnCount).toBe(2);
    expect(read().activeMessages.map(({ id }) => id)).toEqual(["earlier-gm", "synced-player", "synced-gm"]);
    expect(io.streamNarration).toHaveBeenCalledTimes(1);
  } finally {
    driveSyncBusyStore.write(false);
  }
});

it("stops waiting when the turn is aborted during Drive sync", async () => {
  const { read, update: persist } = fixture();
  const update: SessionUpdate = (transform, options) => driveSyncBusyStore.read() ? null : persist(transform, options);
  const controller = new AbortController();
  driveSyncBusyStore.write(true);
  const abortsTurn = setTimeout(() => controller.abort(), 0);

  try {
    await expect(runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn(),
      signal: controller.signal,
    })).rejects.toMatchObject({ name: "TurnCommitError", reason: "sync-busy" });
    expect(io.streamNarration).toHaveBeenCalledTimes(1);
    expect(read().activeMessages).toHaveLength(0);
  } finally {
    clearTimeout(abortsTurn);
    driveSyncBusyStore.write(false);
  }
});

it("rejects a completed turn when the session is gone", async () => {
  const { read: sessionRead } = fixture();
  await expect(runTurn({
    ...settings, session: sessionRead(), read: () => null, update: () => null, input: "I wait", opening: false,
    onProse: vi.fn(), onFactsError: vi.fn(),
  })).rejects.toMatchObject({ name: "TurnCommitError", reason: "commit-refused" });
  expect(io.streamNarration).toHaveBeenCalledTimes(1);
});

it("rejects the turn when the one retry is refused", async () => {
  const { read } = fixture();
  const update: SessionUpdate = () => null;
  driveSyncBusyStore.write(true);
  const clearsBusy = setTimeout(() => driveSyncBusyStore.write(false), 0);

  try {
    await expect(runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn(),
    })).rejects.toMatchObject({ name: "TurnCommitError", reason: "commit-refused" });
    expect(io.streamNarration).toHaveBeenCalledTimes(1);
  } finally {
    clearTimeout(clearsBusy);
    driveSyncBusyStore.write(false);
  }
});

describe("character thoughts", () => {
  const card = { lesson: "l", wantAndFear: "w", attention: "a", reactions: [{ when: "teased", does: "ends the talk" }], talk: "t", contradiction: "c", selfControl: "s", memories: ["Her brother drowned."] };
  const mara = { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], presentInScene: true, characterCard: card };
  const seed = { id: "seed", characterId: "mara", text: "Let him look.", offset: 0 };
  const told = { id: "g", role: "gm" as const, turnNumber: 1, rawText: "Mara shrugs.", prose: "Mara shrugs.", createdAt: "1", inlineThoughts: [seed] };
  function scene(message: Partial<import("../lib/types").ChatMessage> = {}) {
    const access = fixture();
    access.update((session) => ({ ...session, characterFacts: [mara], activeMessages: [{ ...told, ...message }] }));
    return access;
  }

  it("saves a monologue on the exact seed and reuses it", async () => {
    const { read, update: write } = scene();
    write((session) => ({ ...session, updatedAt: "2026-12-01T00:00:00.000Z" }));
    const update: SessionUpdate = (transform, options) => write((current) => {
      const next = transform(current);
      return next && options?.touchUpdatedAt !== false
        ? { ...next, updatedAt: new Date(Date.parse(current.updatedAt) + 1).toISOString() }
        : next;
    });
    io.deepenNpcThought.mockResolvedValue("The old fear returns.");
    await expect(deepenInlineThought("s", "g", "seed", { read, update, ...settings })).resolves.toBe("The old fear returns.");
    await expect(deepenInlineThought("s", "g", "seed", { read, update, ...settings })).resolves.toBe("The old fear returns.");
    expect(io.deepenNpcThought).toHaveBeenCalledTimes(1);
    expect(read().activeMessages[0].inlineThoughts?.[0]).toEqual({ ...seed, monologue: "The old fear returns." });
    expect(read().updatedAt).toBe("2026-12-01T00:00:00.001Z");
  });

  it("saves a player-safe thought on the exact seed and the canonical variant, then reuses it", async () => {
    const { read, update } = scene({
      canonIndex: 0,
      variants: [{ rawText: told.rawText, prose: told.prose, createdAt: "1", inlineThoughts: [seed] }],
    });
    io.revealNpcThought.mockResolvedValue("I don't trust him.");
    await expect(revealInlineThought("s", "g", "seed", { read, update, ...settings })).resolves.toBe("I don't trust him.");
    await expect(revealInlineThought("s", "g", "seed", { read, update, ...settings })).resolves.toBe("I don't trust him.");
    expect(io.revealNpcThought).toHaveBeenCalledOnce();
    expect(read().activeMessages[0].inlineThoughts?.[0]).toEqual({ ...seed, shown: "I don't trust him." });
    expect(read().activeMessages[0].variants?.[0].inlineThoughts).toEqual([{ ...seed, shown: "I don't trust him." }]);
  });

  it("keeps inline thoughts through an edit only when the prose is unchanged", () => {
    const savedThought = { ...seed, monologue: "Mara weighs her words.", shown: "I need time." };
    const { read } = scene({ inlineThoughts: [savedThought] });
    const unchanged = buildEditedTurnSession(read(), "g", {
      rawText: "Mara shrugs. The suggestions changed.", prose: "Mara shrugs.",
    });
    const changed = buildEditedTurnSession(read(), "g", { rawText: "Mara laughs.", prose: "Mara laughs." });
    expect(unchanged?.session.activeMessages[0].inlineThoughts).toEqual([seed]);
    expect(changed?.session.activeMessages[0].inlineThoughts).toBeUndefined();
  });

  it("clears prior kinds when an edit supplies new vectors", () => {
    const { read, update } = fixture();
    update((current) => ({
      ...current,
      activeMessages: [{
        id: "g", role: "gm", turnNumber: 1, rawText: "Mara waits.", prose: "Mara waits.", createdAt: "",
        vectors: ["Mara waits by the door"], vectorKinds: ["talk"],
      }],
    }));
    const edited = buildEditedTurnSession(read(), "g", {
      rawText: "Mara climbs.", prose: "Mara climbs.", vectors: ["Mara climbs the wall"], vectorKinds: ["danger"],
    });

    expect(edited?.session.activeMessages[0].vectorKinds).toBeUndefined();
  });

  it.each([
    { label: "suggestions-only edit", prose: "Mara shrugs.", rawText: "Mara shrugs. The suggestions changed.", keepThoughts: true },
    { label: "prose edit", prose: "Mara laughs.", rawText: "Mara laughs.", keepThoughts: false },
  ])("keeps inline thoughts through a memory rewrite only when the prose is unchanged: $label", async ({ prose, rawText, keepThoughts }) => {
    const savedThought = { ...seed, monologue: "Mara weighs her words.", shown: "I need time." };
    const baselineLedger = createEmptyCampaignLedger();
    const access = scene({
      inlineThoughts: [savedThought],
      memoryBefore: { characterFacts: [], ledger: baselineLedger },
    });
    access.update((current) => ({
      ...current, characterFacts: [], ledger: baselineLedger, startingRelationshipsDone: true,
    }));
    await rewriteEditedTurnMemory({
      ...settings, ...access, messageId: "g", replacement: { prose, rawText },
    });
    const savedThoughts = access.read().activeMessages[0].inlineThoughts;
    if (keepThoughts) expect(savedThoughts).toEqual([seed]);
    else expect(savedThoughts).toBeUndefined();
  });

  it("deduplicates simultaneous requests and discards results after the seed disappears", async () => {
    const { read, update } = scene();
    let resolve!: (text: string) => void;
    io.deepenNpcThought.mockReturnValue(new Promise<string>((done) => { resolve = done; }));
    const first = deepenInlineThought("s", "g", "seed", { read, update, ...settings });
    const second = deepenInlineThought("s", "g", "seed", { read, update, ...settings });
    expect(first).toBe(second);
    const edited = buildEditedTurnSession(read(), "g", { rawText: "Mara laughs.", prose: "Mara laughs." })!;
    update(() => edited.session);
    resolve("Discard this.");
    await expect(first).resolves.toBeNull();
    expect(io.deepenNpcThought).toHaveBeenCalledOnce();
    expect(read().activeMessages[0].inlineThoughts?.[0].monologue).toBeUndefined();
  });

  it("discards a late monologue after its turn is rewound", async () => {
    const { read, update } = scene();
    let resolve!: (text: string) => void;
    io.deepenNpcThought.mockReturnValue(new Promise<string>((done) => { resolve = done; }));
    const pending = deepenInlineThought("s", "g", "seed", { read, update, ...settings });
    update((session) => ({ ...session, activeMessages: [] }));
    resolve("No longer active.");
    await expect(pending).resolves.toBeNull();
    expect(read().activeMessages).toEqual([]);
  });

  it("shows a rejected generation can be retried without saving whitespace", async () => {
    const { read, update } = scene();
    io.deepenNpcThought.mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce("  ");
    await expect(deepenInlineThought("s", "g", "seed", { read, update, ...settings })).rejects.toThrow("busy");
    await expect(deepenInlineThought("s", "g", "seed", { read, update, ...settings })).rejects.toThrow();
    expect(read().activeMessages[0].inlineThoughts?.[0].monologue).toBeUndefined();
  });

  it("keeps each variant's own seeds when canon changes", () => {
    const other = { ...seed, id: "other", text: "She remembers." };
    const { read } = scene({
      inlineThoughts: [seed],
      canonIndex: 1,
      memoryBefore: { characterFacts: [mara], ledger: fixture().read().ledger },
      variants: [
        { rawText: "Mara nods.", prose: "Mara nods.", createdAt: "0", ledgerPatch: {}, inlineThoughts: [other] },
        { rawText: told.rawText, prose: told.prose, createdAt: "1", ledgerPatch: {}, inlineThoughts: [seed] },
      ],
    });
    const switched = switchTurnVariant({ session: read(), messageId: "g", canonIndex: 0 });
    expect(switched?.activeMessages[0].inlineThoughts).toEqual([other]);
  });

  it("keeps thoughts and private memories out of the dialogue prompt", () => {
    const { read } = scene({ dialogue: true, inlineThoughts: [{ ...seed, monologue: "Do not reveal this." }], thoughts: [{ characterId: "mara", text: "Old legacy thought." }] });
    const prompt = buildDialogueContext(read(), "I wave", { participantIds: ["mara"] });
    expect(prompt).toContain("ends the talk");
    expect(prompt).not.toContain("Let him look.");
    expect(prompt).not.toContain("Do not reveal this.");
    expect(prompt).not.toContain("Old legacy thought.");
    expect(prompt).not.toContain("Her brother drowned.");
  });
});

describe("turn rollback eligibility", () => {
  const message = { id: "g", role: "gm" as const, turnNumber: 1, rawText: "Rain.", prose: "Rain.", createdAt: "" };
  const replacement = { prose: "Sun.", rawText: "Sun." };

  it.each([
    ["a pending chapter", { pendingCompression: { reason: "asked", suggestedTitle: "Bells" } }, /chapter/],
    ["an active conversation", { activeDialogue: { participantIds: [], startedAtTurn: 1, volatility: "calm" as const, exchangesSinceExtraction: 0 } }, /conversation/],
    ["a pending dice check", { pendingDiceCheck: {} as never }, /dice/],
  ])("refuses every rollback during %s", async (_name, state, reason) => {
    const session = { ...fixture().read(), activeMessages: [message], ...state };
    expect(turnRollbackBlockReason(session, "g")).toMatch(reason);
    expect(buildEditedTurnSession(session, "g", replacement)).toBeNull();
    expect(switchTurnVariant({ session, messageId: "g", canonIndex: 0 })).toBeNull();
    await expect(rewriteEditedTurnMemory({ ...settings, read: () => session, update: vi.fn(), messageId: "g", replacement })).rejects.toThrow(reason);
  });
});

describe("turn pipeline", () => {
  it("hides streamed and committed thought tags while saving the clean seed at its prose offset", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], isPlayer: false };
    update((session) => ({ ...session, characterFacts: [mara] }));
    const chunks: string[] = [];
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk('<gm_tick>private</gm_tick>A <thought character="Mara">Not yet');
      chunks.push(onProse.mock.lastCall?.[0] ?? "");
      onChunk("</thought>B.");
      chunks.push(onProse.mock.lastCall?.[0] ?? "");
      return '<gm_tick>private</gm_tick>A <thought character="Mara">Not yet</thought>B.';
    });
    const onProse = vi.fn();
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse, onFactsError: vi.fn() });
    expect(chunks[0]).not.toContain("Not yet");
    expect(chunks[1]).not.toContain("Not yet");
    expect(read().activeMessages[0]).toMatchObject({
      prose: "A B.", inlineThoughts: [{ characterId: "mara", text: "Not yet", offset: 2 }],
    });
    expect(read().activeMessages[0].rawText).not.toContain("<thought");
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].latestGmRaw).not.toContain("<thought");
  });

  it("resolves a thought for an NPC created by the same turn's ledger patch", async () => {
    const { read, update } = fixture();
    const player = { id: "player", name: "Sabine", isPlayer: true, knownFacts: [], ignorantOf: [] };
    update((session) => ({ ...session, characterFacts: [player] }));
    const narration = '<gm_tick>private</gm_tick>Mirela steps in. <thought character="Mirela">Gods below—she has her mother\'s eyes…</thought> She looks away.';
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(narration);
      return narration;
    });
    io.extractLedgerUpdate.mockResolvedValueOnce({ characters: [{ id: "mirela", name: "Mirela" }] });

    await runTurn({
      ...settings, session: read(), read, update, input: "", opening: true,
      onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false,
    });

    const message = read().activeMessages.find(({ role }) => role === "gm");
    expect(read().characterFacts.some(({ id }) => id === "mirela")).toBe(true);
    expect(message).toMatchObject({
      prose: "Mirela steps in. She looks away.",
      inlineThoughts: [{
        characterId: "mirela", text: "Gods below—she has her mother's eyes…",
        offset: "Mirela steps in. ".length,
      }],
    });
  });

  it("drops unresolved thoughts when the ledger patch never registers the name", async () => {
    const { read, update } = fixture();
    const narration = '<gm_tick>private</gm_tick><thought character="Ghost">Gone by morning.</thought> Fog settles.';
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(narration);
      return narration;
    });
    io.extractLedgerUpdate.mockResolvedValueOnce({});

    await runTurn({
      ...settings, session: read(), read, update, input: "", opening: true,
      onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false,
    });

    const message = read().activeMessages.find(({ role }) => role === "gm");
    expect(message?.prose).toBe(" Fog settles.");
    expect(message?.inlineThoughts).toEqual([]);
  });

  it("drops unresolved thoughts if the narration changes before its ledger patch lands", async () => {
    const { read, update } = fixture();
    const narration = '<gm_tick>private</gm_tick><thought character="Mirela">Not yet.</thought> The door opens.';
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(narration);
      return narration;
    });
    io.extractLedgerUpdate.mockImplementationOnce(async () => {
      const parsedMessage = read().activeMessages.findLast(({ role }) => role === "gm");
      update((session) => ({
        ...session,
        activeMessages: session.activeMessages.map((message) => message.id === parsedMessage?.id
          ? { ...message, rawText: "An edit landed.", prose: "An edit landed." }
          : message),
      }));
      return { characters: [{ id: "mirela", name: "Mirela" }] };
    });

    await runTurn({
      ...settings, session: read(), read, update, input: "", opening: true,
      onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false,
    });

    const message = read().activeMessages.find(({ role }) => role === "gm");
    expect(message).toMatchObject({ rawText: "An edit landed.", prose: "An edit landed." });
    expect(message?.inlineThoughts).toEqual([]);
  });

  it("streams only prose, records a turn, and signals opening scene art", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, narrationTweaks: ["Slow the pacing.", "Increase the difficulty."] }));
    const onProse = vi.fn();
    const onProgress = vi.fn();
    const thinkingModels = { ...DEFAULT_MODEL_CONFIG, narrationThinking: "high" as const, mechanicsThinking: "low" as const };
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk("<gm_tick>private");
      expect(onProgress.mock.calls).toEqual([["planning"]]);
      onChunk("</gm_tick>Fog rolls in.");
      expect(onProgress.mock.calls).toEqual([["planning"], ["writing"]]);
      return "<gm_tick>private</gm_tick>Fog rolls in.";
    });
    const scene = await runTurn({ ...settings, models: thinkingModels, session: read(), read, update, input: "", opening: true, onProse, onFactsError: vi.fn(), onProgress });
    expect(onProse.mock.calls).toEqual([["Fog rolls in."]]);
    expect(onProgress.mock.calls).toEqual([["planning"], ["writing"], ["saving"]]);
    expect(io.streamNarration.mock.lastCall?.[0].thinkingLevel).toBe("high");
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].thinkingLevel).toBe("low");
    expect(io.streamNarration.mock.lastCall?.[0].prompt).toMatch(
      /^## PERMANENT NARRATION TWEAKS \(PLAYER DIRECTIVES — BINDING\)[\s\S]*?\["Slow the pacing\.","Increase the difficulty\."\]/,
    );
    expect(read().turnCount).toBe(1);
    expect(read().activeMessages).toMatchObject([{ prose: "Fog rolls in.", gmTick: "private" }]);
    expect(scene?.message.id).toBe(read().activeMessages[0].id);
  });

  it("coalesces stream parsing and prose updates by frame, skips invisible chunks, and flushes the final prose", async () => {
    const { read, update } = fixture();
    const onProse = vi.fn();
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrame = 0;
    const request = vi.fn((callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    const cancel = vi.fn((id: number) => frames.delete(id));
    function frame() {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(0));
    }
    vi.stubGlobal("requestAnimationFrame", request);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    try {
      io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
        onChunk("<gm_tick>");
        onChunk("private plan");
        expect(request).toHaveBeenCalledTimes(1);
        frame();
        expect(onProse).not.toHaveBeenCalled();
        onChunk("</gm_tick>Fog");
        onChunk(" rolls");
        expect(request).toHaveBeenCalledTimes(2);
        frame();
        expect(onProse.mock.calls).toEqual([["Fog rolls"]]);
        onChunk(" ");
        frame();
        expect(onProse.mock.calls).toEqual([["Fog rolls"]]);
        onChunk("in.");
        return "<gm_tick>private plan</gm_tick>Fog rolls in.";
      });
      const turn = { ...settings, session: read(), read, update, input: "", opening: true, onProse, onFactsError: vi.fn() };
      await runTurn(turn);
      expect(onProse.mock.calls).toEqual([["Fog rolls"], ["Fog rolls in."]]);
      expect(cancel).toHaveBeenCalledWith(4);
      frame();
      expect(onProse).toHaveBeenCalledTimes(2);

      io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
        onChunk("Unsent prose");
        throw new Error("stream failed");
      });
      await expect(runTurn(turn)).rejects.toThrow("stream failed");
      expect(cancel).toHaveBeenCalledWith(5);
      frame();
      expect(onProse).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });


  it("appends metered generation costs to the active turn and keeps billable costs when narration fails", async () => {
    const { read, update: write } = fixture();
    const update: SessionUpdate = (transform, options) => write((current) => {
      const next = transform(current);
      return next && options?.touchUpdatedAt !== false ? drainQueuedGenerationCosts(current.id, next) : next;
    });
    const measurement = {
      kind: "narration" as const,
      model: "gemini-helium",
      usage: { inputTokens: 100, outputTokens: 10, thinkingTokens: 0, totalTokens: 110 },
      costUsd: 0.000225,
      costBasis: "token-usage" as const,
    };
    io.streamNarration.mockImplementationOnce(async ({ onChunk, onGenerationCost }) => {
      onGenerationCost(measurement);
      onChunk("Fog rolls in.");
      return "Fog rolls in.";
    });
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(read().generationCosts).toHaveLength(1);
    expect(read().generationCosts?.[0]).toMatchObject({
      kind: "narration", model: "gemini-helium", turnNumber: 1, inputTokens: 100,
      outputTokens: 10, costUsd: 0.000225, costBasis: "token-usage",
    });

    io.streamNarration.mockImplementationOnce(async ({ onGenerationCost }) => {
      onGenerationCost({ ...measurement, detail: "partial stream" });
      throw new Error("stream interrupted");
    });
    await expect(runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() }))
      .rejects.toThrow("stream interrupted");
    flushQueuedGenerationCosts(read().id, update);
    expect(read().generationCosts).toHaveLength(2);
    expect(read().generationCosts?.[1]).toMatchObject({ turnNumber: 2, detail: "partial stream" });
    expect(read().turnCount).toBe(1);
  });

  it("uses decision-ranked journal memories before non-opening narration but not before an opening", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, turnCount: 1, activeMessages: [{ id: "gm", role: "gm", turnNumber: 1, rawText: "A door", prose: "A door", createdAt: "" }] }));
    const memory = {
      id: "j_key", turnNumber: 1, kind: "inventory" as const, text: "The iron key opens the blue door.", provenance: "observed" as const,
      actorIds: ["pc"], witnessIds: ["pc"], informedIds: [], importance: 4, tags: ["iron key"], aboutEntryIds: [], status: "active" as const, supersedes: [], createdAt: "",
    };
    io.recallNarrationJournalMemories.mockResolvedValueOnce({ memories: [memory] });
    await runTurn({ ...settings, session: read(), read, update, input: "I unlock the blue door", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(io.recallNarrationJournalMemories).toHaveBeenCalledWith(expect.objectContaining({ model: DEFAULT_MODEL_CONFIG.decisionModel, playerInput: "I unlock the blue door" }));
    expect(io.streamNarration.mock.lastCall?.[0].prompt).toContain("The iron key opens the blue door.");

    io.recallNarrationJournalMemories.mockClear();
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(io.recallNarrationJournalMemories).not.toHaveBeenCalled();
  });

  it("tries failed recall and turn decisions once more, then saves the turn either way", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, turnCount: 1, activeMessages: [{ id: "gm", role: "gm", turnNumber: 1, rawText: "A door", prose: "A door", createdAt: "" }] }));
    io.recallNarrationJournalMemories.mockRejectedValueOnce(new Error("recall unavailable")).mockRejectedValueOnce(new Error("recall unavailable"));
    io.evaluateTurnDecisions.mockResolvedValueOnce({ sceneChanged: false, chapterBoundary: false, isOocCompress: false, degraded: true });
    const onRetry = vi.fn();
    const onProgress = vi.fn();
    const scene = await runTurn({
      ...settings, session: read(), read, update, input: "I wait", opening: false,
      onProse: vi.fn(), onFactsError: vi.fn(), onRetry, onProgress,
    });
    expect(scene).toBeNull();
    expect(read().turnCount).toBe(2);
    expect(onProgress.mock.calls).toEqual([["remembering"], ["planning"], ["writing"], ["saving"]]);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("keeps the turn's memories when a second try succeeds", async () => {
    const { read, update } = fixture();
    const onFactsError = vi.fn(), onRetry = vi.fn();
    io.extractLedgerUpdate.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ characters: [{ id: "mara", name: "Mara" }] });
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError, onRetry });
    expect(read().characterFacts.map(({ id }) => id)).toContain("mara");
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onFactsError).not.toHaveBeenCalled();
  });

  it("asks for memories again when the first answer only reuses an earlier ranking", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, turnCount: 1, activeMessages: [{ id: "gm", role: "gm", turnNumber: 1, rawText: "A door", prose: "A door", createdAt: "" }] }));
    const onRetry = vi.fn();
    io.recallNarrationJournalMemories.mockClear();
    io.recallNarrationJournalMemories.mockResolvedValueOnce({ memories: [], failureStage: "memory-rank" });
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn(), onRetry });
    expect(io.recallNarrationJournalMemories).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("retries NPC identity card generation after a failure instead of caching it permanently", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [] };
    update((session) => ({ ...session, characterFacts: [mara] }));
    io.generateIdentityCard.mockRejectedValueOnce(new Error("identity unavailable"));
    await expect(ensureIdentityCard(read().id, mara, "Mara watches the door.", { read, update, ...settings })).resolves.toBe(false);
    await expect(ensureIdentityCard(read().id, mara, "Mara watches the door.", { read, update, ...settings })).resolves.toBe(true);
    expect(io.generateIdentityCard).toHaveBeenCalledTimes(2);
    expect(read().characterFacts[0].characterCard).toMatchObject({ talk: "short and dry" });
  });

  it("writes cards one at a time, so each new voice can stand apart from the last, even after a failure", async () => {
    const { read, update } = fixture();
    const people = ["mara", "oda", "tomas"].map((id) => ({ id, name: id, knownFacts: [], ignorantOf: [] }));
    update((session) => ({ ...session, characterFacts: people }));
    const seen: string[][] = [];
    io.generateIdentityCard.mockClear();
    const write = io.generateIdentityCard.getMockImplementation()!;
    io.generateIdentityCard.mockImplementation(async (request) => {
      seen.push(request.session.characterFacts.flatMap(({ id, characterCard }: { id: string; characterCard?: object }) => characterCard ? [id] : []));
      if (request.characterId === "oda") throw new Error("busy");
      return write(request);
    });
    await Promise.all(people.map((person) => ensureIdentityCard(read().id, person, "", { read, update, ...settings })));
    expect(seen).toEqual([[], ["mara"], ["mara"]]);
  });

  it("keeps only the latest turn memory snapshot, captured before extraction", async () => {
    const { read, update } = fixture();
    io.extractLedgerUpdate.mockResolvedValueOnce({}).mockResolvedValueOnce({
      inventory: [{ op: "add", id: "item_key", name: "iron key", quantity: 1, holder: { type: "player" } }],
    });
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    const firstId = read().activeMessages.findLast(({ role }) => role === "gm")?.id;
    expect(read().activeMessages.find(({ id }) => id === firstId)?.memoryBefore).toBeDefined();
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    const gmMessages = read().activeMessages.filter(({ role }) => role === "gm");
    expect(gmMessages[0].memoryBefore).toBeUndefined();
    expect(gmMessages[1].memoryBefore).toBeDefined();
    expect(gmMessages[1].memoryBefore?.ledger.inventory).toEqual([]);
    expect(read().ledger.inventory).toHaveLength(1);
  });


  it("prunes portrait assets retained only by a replaced turn memory snapshot", async () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [], referenceImageId: "old-portrait" }];
    update((session) => ({
      ...session,
      turnCount: 1,
      characterFacts: [{ ...baselineFacts[0], referenceImageId: undefined }],
      activeMessages: [{ id: "gm", role: "gm", turnNumber: 1, rawText: "Rain", prose: "Rain", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: createEmptyCampaignLedger() } }],
    }));
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(io.deleteSceneImages).toHaveBeenCalledWith(["old-portrait"]);
  });

  it("opens confirmation without a narration or Decisions call for a local OOC command", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, turnCount: 1, activeMessages: [{
      id: "gm", role: "gm", turnNumber: 1, rawText: "A door", prose: "A door", createdAt: "",
    }] }));
    const options = { ...settings, session: read(), read, update, input: " /compress", opening: false, onProse: vi.fn(), onFactsError: vi.fn() };
    expect(await runTurn(options)).toBeNull();
    expect(read().pendingCompression?.reason).toMatch(/requested/i);
    expect(read().turnCount).toBe(1);
    expect(io.streamNarration).not.toHaveBeenCalled();
    expect(io.evaluateTurnDecisions).not.toHaveBeenCalled();
    expect(io.compressChapter).not.toHaveBeenCalled();
  });

  it("persists the narrative and decision-driven proposal even if fact extraction fails", async () => {
    const { read, update } = fixture();
    const onFactsError = vi.fn();
    io.evaluateTurnDecisions.mockResolvedValueOnce({ sceneChanged: false, chapterBoundary: true, isOocCompress: false });
    io.extractLedgerUpdate.mockRejectedValueOnce(new Error("mechanics failed")).mockRejectedValueOnce(new Error("mechanics failed"));
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError });
    expect(read().activeMessages.map(({ role }) => role)).toEqual(["player", "gm"]);
    expect(read().pendingCompression?.reason).toMatch(/boundary/i);
    expect(onFactsError).toHaveBeenCalledTimes(1);
    expect(io.compressChapter).not.toHaveBeenCalled();
  });


  it("applies a validated ledger delta without dropping portraits or unchanged facts", async () => {
    const { read, update } = fixture();
    const pc = { id: "pc", name: "Courier", isPlayer: true, knownFacts: ["Courier carries a debt."], ignorantOf: [], visualAnchor: "Green scarf", referenceImageId: "pc-ref" };
    const mara = { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] };
    update((session) => ({ ...session, characterFacts: [pc, mara] }));
    io.extractLedgerUpdate.mockResolvedValue({
      locations: [{ id: "loc_tavern", label: "Tide Tavern" }],
      playerLocationId: "loc_tavern",
      characters: [{ id: "pc", locationId: "loc_tavern", presence: "present" }, { id: "mara", locationId: "loc_tavern", presence: "absent" }],
      inventory: [{ op: "add", id: "item_key", name: "brass key", quantity: 1, holder: { type: "player" } }],
      journal: [{ id: "journal_key", kind: "inventory", text: "Courier picked up the brass key.", provenance: "observed", actorIds: ["pc"], witnessIds: ["pc"], locationId: "loc_tavern", locationResolution: "exact", importance: 4, tags: ["key"] }],
    });
    await runTurn({ ...settings, session: read(), read, update, input: "I take the key", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(read().characterFacts[0]).toMatchObject({ referenceImageId: "pc-ref", visualAnchor: "Green scarf", knownFacts: ["Courier carries a debt."], locationId: "loc_tavern" });
    expect(read().ledger.playerLocationId).toBe("loc_tavern");
    expect(read().ledger.inventory[0]).toMatchObject({ id: "item_key", holder: { type: "player" } });
    expect(read().ledger.journal[0]).toMatchObject({ id: "journal_key", witnessIds: ["pc"], turnNumber: 1 });
    expect(read().characterFacts[1].presentInScene).toBe(false);
  });

  it("rejects impossible ledger operations while retaining the narration", async () => {
    const { read, update } = fixture();
    const pc = { id: "pc", name: "Courier", isPlayer: true, knownFacts: [], ignorantOf: [] };
    update((session) => ({ ...session, characterFacts: [pc] }));
    io.extractLedgerUpdate.mockResolvedValue({
      inventory: [{ op: "move", itemId: "item_missing", to: { type: "player" } }],
      journal: [{ id: "journal_impossible", kind: "event", text: "Mara saw it happen.", provenance: "observed", witnessIds: ["missing_npc"], locationResolution: "final-scene", importance: 3 }],
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onFactsError = vi.fn();
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError });
    expect(read().activeMessages).toHaveLength(2);
    expect(onFactsError).toHaveBeenCalledTimes(1);
    expect(read().ledger.inventory).toEqual([]);
    expect(read().ledger.journal).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("does not record an incomplete narration", async () => {
    const { read, update } = fixture();
    io.streamNarration.mockRejectedValueOnce(new Error("stream interrupted"));
    await expect(runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() }))
      .rejects.toThrow("stream interrupted");
    expect(read().activeMessages).toEqual([]);
    expect(io.evaluateTurnDecisions).not.toHaveBeenCalled();
  });

  it("reports the completed game-master message once for automatic narration", async () => {
    const { read, update } = fixture();
    const onMessage = vi.fn();
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn(), onMessage });
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(onMessage.mock.calls[0][0]).toMatchObject({ role: "gm", prose: "Fog rolls in." });
    expect(onMessage.mock.calls[0][1].id).toBe("s");
  });

  it("does not generate character portraits when automatic portrait generation is disabled", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] };
    update((session) => ({ ...session, characterFacts: [mara] }));
    io.extractLedgerUpdate.mockResolvedValue({});
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false });
    expect(io.generateReferencePortrait).not.toHaveBeenCalled();
  });

  it("re-reads the automatic portrait toggle after the turn finishes", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] };
    let enabled = true;
    update((session) => ({ ...session, characterFacts: [mara] }));
    io.extractLedgerUpdate.mockImplementation(async () => {
      enabled = false;
      return {};
    });
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: () => enabled });
    expect(io.generateReferencePortrait).not.toHaveBeenCalled();
  });
});


describe("ledger extraction rejection retry", () => {
  it("retries extraction once with rejection feedback when the first patch loses operations", async () => {
    const { read, update } = fixture();
    io.extractLedgerUpdate
      .mockResolvedValueOnce({ journal: [{ id: "dup", kind: "event", text: "first", provenance: "observed", locationResolution: "unknown", importance: 3 }] })
      .mockResolvedValueOnce({ journal: [{ id: "unique-turn1", kind: "event", text: "corrected memory", provenance: "observed", locationResolution: "unknown", importance: 3 }] });
    // pre-seed a journal entry whose id collides with the first patch
    update((session) => ({ ...session, ledger: { ...session.ledger, journal: [{ id: "dup", kind: "event" as const, text: "existing", provenance: "observed" as const, importance: 3 as const, turn: 1, createdAt: "", tags: [], active: true }] as never[] } }));
    await runTurn({ ...settings, session: read(), read, update, input: "I look around", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false });
    expect(io.extractLedgerUpdate).toHaveBeenCalledTimes(2);
    const retryArgs = io.extractLedgerUpdate.mock.calls[1][0] as { correctionFeedback?: string };
    expect(retryArgs.correctionFeedback).toContain("journal");
    expect(read().ledger.journal.some((entry) => entry.text === "corrected memory")).toBe(true);
  });

  it("does not retry when the first patch applies cleanly", async () => {
    const { read, update } = fixture();
    io.extractLedgerUpdate.mockResolvedValue({ journal: [{ id: "clean-turn1", kind: "event", text: "clean memory", provenance: "observed", locationResolution: "unknown", importance: 3 }] });
    await runTurn({ ...settings, session: read(), read, update, input: "I look around", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false });
    expect(io.extractLedgerUpdate).toHaveBeenCalledTimes(1);
    expect(read().ledger.journal.some((entry) => entry.text === "clean memory")).toBe(true);
  });

  it("never lets an under-complete retry discard valid operations from the first patch", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, ledger: { ...session.ledger, journal: [{ id: "dup", kind: "event" as const, text: "existing", provenance: "observed" as const, importance: 3 as const, turn: 1, createdAt: "", tags: [], active: true }] as never[] } }));
    io.extractLedgerUpdate
      .mockResolvedValueOnce({ journal: [
        { id: "dup", kind: "event", text: "colliding memory", provenance: "observed", locationResolution: "unknown", importance: 3 },
        { id: "valid-turn1", kind: "event", text: "valid memory that must survive", provenance: "observed", locationResolution: "unknown", importance: 3 },
      ] })
      .mockResolvedValueOnce({}); // empty retry: zero rejections but loses everything
    await runTurn({ ...settings, session: read(), read, update, input: "I look around", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false });
    expect(io.extractLedgerUpdate).toHaveBeenCalledTimes(2);
    expect(read().ledger.journal.some((entry) => entry.text === "valid memory that must survive")).toBe(true);
  });

  it("keeps the first patch when the retry fails", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, ledger: { ...session.ledger, journal: [{ id: "dup", kind: "event" as const, text: "existing", provenance: "observed" as const, importance: 3 as const, turn: 1, createdAt: "", tags: [], active: true }] as never[] } }));
    io.extractLedgerUpdate
      .mockResolvedValueOnce({ journal: [{ id: "dup", kind: "event", text: "first attempt memory", provenance: "observed", locationResolution: "unknown", importance: 3 }] })
      .mockRejectedValueOnce(new Error("retry failed"));
    await runTurn({ ...settings, session: read(), read, update, input: "I look around", opening: true, onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false });
    expect(io.extractLedgerUpdate).toHaveBeenCalledTimes(2);
    // first patch still applied: its non-colliding operations survive, colliding one rejected
    expect(read().ledger.journal.some((entry) => entry.id === "dup" && entry.text === "existing")).toBe(true);
  });
});

describe("turn edit memory rewriting", () => {

  it("keeps thought-tag text literal in a player-authored edit", async () => {
    const { read, update } = fixture();
    const player = { id: "player", name: "Sabine", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const ledger = createEmptyCampaignLedger();
    update((session) => ({
      ...session,
      characterFacts: [player],
      ledger,
      activeMessages: [{
        id: "gm", role: "gm", turnNumber: 1, rawText: "Mara shrugs.", prose: "Mara shrugs.",
        createdAt: "before", memoryBefore: { characterFacts: [player], ledger },
      }],
    }));
    const tagOnlyEdit = '<thought character="Mara">I can still hear the rain.</thought>';

    await rewriteEditedTurnMemory({
      ...settings, read, update, messageId: "gm",
      replacement: { prose: tagOnlyEdit, rawText: tagOnlyEdit },
    });

    expect(read().activeMessages[0]).toMatchObject({ prose: tagOnlyEdit, rawText: tagOnlyEdit });
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].latestGmRaw).toBe(tagOnlyEdit);
  });

  it("restores a portrait when the edited extraction reuses a newly introduced character", async () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] }];
    const baselineLedger = createEmptyCampaignLedger();
    update((session) => ({
      ...session,
      characterFacts: [...baselineFacts, { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [], referenceImageId: "mara-portrait" }],
      ledger: baselineLedger,
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I call Mara", prose: "I call Mara", createdAt: "" },
        { id: "gm", role: "gm", turnNumber: 1, rawText: "Mara arrives", prose: "Mara arrives", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: baselineLedger } },
      ],
    }));
    io.extractLedgerUpdate.mockResolvedValueOnce({ characters: [{ id: "mara", name: "Mara" }] });
    await rewriteEditedTurnMemory({
      ...settings, read, update, messageId: "gm",
      replacement: { prose: "Mara steps from the fog", rawText: "Mara steps from the fog", vectors: [] },
    });
    expect(read().characterFacts.find(({ id }) => id === "mara")?.referenceImageId).toBe("mara-portrait");
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].assetCharacters).toEqual([expect.objectContaining({ id: "mara", name: "Mara" })]);
    expect(io.deleteSceneImages).not.toHaveBeenCalledWith(["mara-portrait"]);
  });




  it("restores the asset character name when edited extraction reuses the id without repeating it", async () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] }];
    const baselineLedger = createEmptyCampaignLedger();
    update((session) => ({
      ...session,
      characterFacts: [...baselineFacts, { id: "mara", name: "Mara", role: "smuggler", visualAnchor: "green scarf", knownFacts: [], ignorantOf: [], referenceImageId: "mara-portrait" }],
      ledger: baselineLedger,
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I call Mara", prose: "I call Mara", createdAt: "" },
        { id: "gm", role: "gm", turnNumber: 1, rawText: "Mara arrives", prose: "Mara arrives", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: baselineLedger } },
      ],
    }));
    io.extractLedgerUpdate.mockResolvedValueOnce({ characters: [{ id: "mara" }] });
    await rewriteEditedTurnMemory({
      ...settings, read, update, messageId: "gm",
      replacement: { prose: "Mara steps from the fog", rawText: "Mara steps from the fog", vectors: [] },
    });
    expect(read().characterFacts.find(({ id }) => id === "mara")).toMatchObject({ name: "Mara", referenceImageId: "mara-portrait" });
    expect(read().characterFacts.find(({ id }) => id === "mara")?.role).toBeUndefined();
    expect(read().characterFacts.find(({ id }) => id === "mara")?.visualAnchor).toBeUndefined();
    expect(io.deleteSceneImages).not.toHaveBeenCalledWith(["mara-portrait"]);
  });

  it("does not copy a portrait to a different namesake when extraction assigns a new id", async () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] }];
    const baselineLedger = createEmptyCampaignLedger();
    update((session) => ({
      ...session,
      characterFacts: [...baselineFacts, { id: "mara_original", name: "Mara Vale", knownFacts: [], ignorantOf: [], referenceImageId: "mara-portrait" }],
      ledger: baselineLedger,
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I call Mara", prose: "I call Mara", createdAt: "" },
        { id: "gm", role: "gm", turnNumber: 1, rawText: "Mara arrives", prose: "Mara arrives", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: baselineLedger } },
      ],
    }));
    io.extractLedgerUpdate.mockResolvedValueOnce({ characters: [{ id: "mara_rewritten", name: "Mara Vale" }] });
    await rewriteEditedTurnMemory({
      ...settings, read, update, messageId: "gm",
      replacement: { prose: "Mara steps from the fog", rawText: "Mara steps from the fog", vectors: [] },
    });
    expect(read().characterFacts.find(({ id }) => id === "mara_rewritten")?.referenceImageId).toBeUndefined();
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].assetCharacters).toEqual([expect.objectContaining({ id: "mara_original", name: "Mara Vale" })]);
    expect(io.deleteSceneImages).toHaveBeenCalledWith(["mara-portrait"]);
  });

  it("re-extracts memory from the edited turn after rolling back the original turn state", async () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] }];
    const baselineLedger = createEmptyCampaignLedger();
    update((session) => ({
      ...session,
      characterFacts: [{ ...baselineFacts[0], knownFacts: ["Rook has the key."] }],
      ledger: {
        ...baselineLedger,
        inventory: [{ id: "item_key", name: "iron key", quantity: 1, holder: { type: "player" as const }, firstTurn: 1, updatedTurn: 1 }],
      },
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I take the key", prose: "I take the key", createdAt: "" },
        { id: "gm", role: "gm", turnNumber: 1, rawText: "You take the key", prose: "You take the key", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: baselineLedger } },
      ],
    }));
    io.extractLedgerUpdate.mockResolvedValueOnce({
      inventory: [{ op: "add", id: "item_shard", name: "iron shard", quantity: 1, holder: { type: "player" } }],
      playerLocationId: "nowhere",
    });
    const result = await rewriteEditedTurnMemory({
      ...settings, read, update, messageId: "gm",
      replacement: { prose: "The key crumbles into a shard", rawText: "The key crumbles into a shard", vectors: [] },
    });
    expect(result.rejected).toHaveLength(1);
    expect(read().activeMessages[1].memoryRejections).toEqual(["playerLocation[0]: Player location does not exist."]);
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].playerInput).toBe("I take the key");
    expect(io.extractLedgerUpdate.mock.lastCall?.[0].session.ledger.inventory).toEqual([]);
    expect(read().activeMessages[1].prose).toBe("The key crumbles into a shard");
    expect(read().ledger.inventory.map(({ id }) => id)).toEqual(["item_shard"]);
    expect(read().characterFacts[0].knownFacts).toEqual([]);
  });

  it("rolls the candidate session back to the retained pre-turn memory and reuses it on repeated edits", () => {
    const { read, update } = fixture();
    const baselineFacts = [{ id: "pc", name: "Rook", isPlayer: true, knownFacts: [], ignorantOf: [] }];
    const baselineLedger = createEmptyCampaignLedger();
    const evolvedLedger = {
      ...baselineLedger,
      inventory: [{ id: "item_key", name: "iron key", quantity: 1, holder: { type: "player" as const }, firstTurn: 1, updatedTurn: 1 }],
    };
    update((session) => ({
      ...session,
      characterFacts: [{ ...baselineFacts[0], knownFacts: ["Rook has the key."], referenceImageId: "current-portrait" }],
      ledger: evolvedLedger,
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I take the key", prose: "I take the key", createdAt: "" },
        { id: "gm", role: "gm", turnNumber: 1, rawText: "You take the key", prose: "You take the key", createdAt: "", memoryBefore: { characterFacts: baselineFacts, ledger: baselineLedger } },
      ],
    }));
    const edited = buildEditedTurnSession(read(), "gm", { prose: "The key crumbles", rawText: "The key crumbles", vectors: [] });
    expect(edited?.playerInput).toBe("I take the key");
    expect(edited?.session.characterFacts[0].knownFacts).toEqual([]);
    expect(edited?.session.characterFacts[0].referenceImageId).toBe("current-portrait");
    expect(edited?.session.ledger.inventory).toEqual([]);
    expect(edited?.session.activeMessages[1]).toMatchObject({ prose: "The key crumbles" });
    const repeated = buildEditedTurnSession(edited!.session, "gm", { prose: "The key was never there", rawText: "The key was never there" });
    expect(repeated?.session.ledger.inventory).toEqual([]);
    expect(buildEditedTurnSession(read(), "player", { prose: "No", rawText: "No" })).toBeNull();
  });
});

describe("chapter confirmation", () => {
  it("observes player preferences once with chapter inputs, earlier chapters, and declined notes", async () => {
    const { read, update } = fixture();
    const earlierChapters = Array.from({ length: 4 }, (_, index) => ({
      id: `chapter-${index + 1}`,
      chapterNumber: index + 1,
      title: `Chapter ${index + 1}`,
      summary: `Summary ${index + 1}`,
      compressedAt: "",
      turnRange: [index + 1, index + 1] as [number, number],
    }));
    const playerInputs = Array.from({ length: 42 }, (_, index) => `Player input ${index + 1}`);
    const activeMessages = playerInputs.flatMap((rawText, index) => [
      { id: `player-${index + 1}`, role: "player" as const, turnNumber: index + 1, rawText, prose: rawText, createdAt: "" },
      { id: `gm-${index + 1}`, role: "gm" as const, turnNumber: index + 1, rawText: `GM text ${index + 1}`, prose: `GM text ${index + 1}`, createdAt: "" },
    ]);
    update((session) => ({
      ...session,
      chapters: earlierChapters,
      activeMessages,
      turnCount: playerInputs.length,
      pendingCompression: { reason: "Manual", suggestedTitle: "The new chapter" },
    }));
    io.compressChapter.mockResolvedValue({ title: "The new chapter", summary: "The latest story." });
    io.loadPlayerProfile.mockReturnValue({
      version: 1,
      customNarrators: [],
      activeNarratorId: "narrator-chronicler",
      notesByNarrator: {
        "narrator-chronicler": [{ id: "known", text: "Likes measured pacing.", source: "recommendation", createdAt: "" }],
      },
      recommendations: [
        { id: "dismissed", narratorId: "narrator-chronicler", proposal: "Keep it short?", note: "Keep combat scenes brief.", fingerprint: "keep combat scenes brief", status: "dismissed", createdAt: "" },
        { id: "accepted", narratorId: "narrator-chronicler", proposal: "More detail?", note: "Likes detailed locations.", fingerprint: "likes detailed locations", status: "accepted", createdAt: "" },
        { id: "other", narratorId: "another-narrator", proposal: "More jokes?", note: "Likes jokes.", fingerprint: "likes jokes", status: "dismissed", createdAt: "" },
      ],
      updatedAt: "",
    });

    await confirmChapter({ ...settings, read, update });

    expect(io.observePlayerPreference).toHaveBeenCalledOnce();
    const request = io.observePlayerPreference.mock.calls[0]?.[0] as {
      model: string;
      playerInputs: string[];
      existingNotes: string[];
      declinedNotes: string[];
      endedChapter: { title: string; summary: string };
      earlierChapters: { title: string; summary: string }[];
      onGenerationCost?: unknown;
    };
    expect(request.model).toBe(DEFAULT_MODEL_CONFIG.mechanicsModel);
    expect(request.playerInputs).toEqual(playerInputs.slice(-40));
    expect(request.existingNotes).toEqual(["Likes measured pacing."]);
    expect(request.declinedNotes).toEqual(["Keep combat scenes brief."]);
    expect(request.endedChapter).toEqual({ title: "The new chapter", summary: "The latest story." });
    expect(request.earlierChapters).toEqual([
      { title: "Chapter 2", summary: "Summary 2" },
      { title: "Chapter 3", summary: "Summary 3" },
      { title: "Chapter 4", summary: "Summary 4" },
    ]);
    expect(request.onGenerationCost).toEqual(expect.any(Function));
    expect(read().chapters.at(-1)).toMatchObject({ title: "The new chapter", summary: "The latest story." });
  });

  it("does not observe when the pending chapter changes before its archive commits", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session,
      turnCount: 5,
      activeMessages: Array.from({ length: 5 }, (_, index) => ({
        id: `player-${index + 1}`, role: "player" as const, turnNumber: index + 1,
        rawText: `Player input ${index + 1}`, prose: `Player input ${index + 1}`, createdAt: "",
      })),
      pendingCompression: { reason: "Manual", suggestedTitle: "Original" },
    }));
    io.compressChapter.mockImplementationOnce(async () => {
      update((session) => ({ ...session, pendingCompression: { reason: "Manual", suggestedTitle: "Changed" } }));
      return { title: "Original", summary: "Not archived." };
    });

    await confirmChapter({ ...settings, read, update });

    expect(read().chapters).toEqual([]);
    expect(read().pendingCompression?.suggestedTitle).toBe("Changed");
    expect(io.observePlayerPreference).not.toHaveBeenCalled();
  });

  it("does not observe when an archived chapter has fewer than five player inputs", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session,
      turnCount: 4,
      activeMessages: Array.from({ length: 4 }, (_, index) => ({
        id: `player-${index + 1}`, role: "player" as const, turnNumber: index + 1,
        rawText: `Player input ${index + 1}`, prose: `Player input ${index + 1}`, createdAt: "",
      })),
      pendingCompression: { reason: "Manual", suggestedTitle: "Short chapter" },
    }));
    io.compressChapter.mockResolvedValue({ title: "Short chapter", summary: "Only a few inputs." });

    await confirmChapter({ ...settings, read, update });

    expect(read().chapters).toHaveLength(1);
    expect(io.observePlayerPreference).not.toHaveBeenCalled();
  });

  it("requires a proposal, preserves it on failure, and swaps transcript for permanent text on success", async () => {
    const { read, update } = fixture();
    await confirmChapter({ ...settings, read, update });
    expect(io.compressChapter).not.toHaveBeenCalled();
    await runTurn({ ...settings, session: read(), read, update, input: "I wait", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    update((session) => ({ ...session, pendingCompression: { reason: "Manual", suggestedTitle: "Chapter 1" } }));
    io.compressChapter.mockRejectedValueOnce(new Error("Try again")).mockResolvedValueOnce({ title: "The fog", summary: "The courier waited." });
    await expect(confirmChapter({ ...settings, read, update })).rejects.toThrow("Try again");
    expect(read().pendingCompression).not.toBeNull();
    expect(read().activeMessages).toHaveLength(2);
    await confirmChapter({ ...settings, read, update });
    expect(read().chapters).toMatchObject([{ title: "The fog", summary: "The courier waited.", turnRange: [1, 1] }]);
    expect(read().pendingCompression).toBeNull();
    expect(read().activeMessages).toEqual([]);
    expect(read().turnCount).toBe(1);
  });

  it("seeds growth notes at the next turn so chapter ranges never overlap", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session,
      difficulty: "normal",
      playerMechanics: normalizePlayerMechanics({
        abilityScores: { str: 10, dex: 14, con: 12, int: 13, wis: 11, cha: 12 },
        proficiencyBonus: 2, skills: [], feats: [], growthLog: [], progress: [], powerSummary: "",
      }).mechanics,
    }));
    await runTurn({ ...settings, session: read(), read, update, input: "I train at the gym", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    update((session) => ({ ...session, pendingCompression: { reason: "Manual", suggestedTitle: "Chapter 1" } }));
    io.assessChapterGrowth.mockResolvedValue([
      { kind: "ability", target: "str", rationale: "trained hard", amount: 0.5 },
      { kind: "ability", target: "str", rationale: "relentless labor", amount: 0.5 },
    ]);
    io.compressChapter.mockResolvedValue({ title: "Training", summary: "The courier trained." });
    await confirmChapter({ ...settings, read, update });
    const note = read().activeMessages[0];
    expect(note?.role).toBe("system");
    expect(note?.turnNumber).toBe(read().turnCount + 1);
    expect(read().chapters[0]?.turnRange[1]).toBe(read().turnCount);
    // even if compressed again without further play, ranges cannot overlap
    expect(note!.turnNumber).toBeGreaterThan(read().chapters[0]!.turnRange[1]);
  });
});

describe("scene paintings", () => {
  it("loads references, saves the image before attaching it, and cleans up a stale image", async () => {
    const { read, update } = fixture();
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    update((session) => ({ ...session, recentSceneImageIds: ["a", "b", "c"] }));
    io.loadSceneImage.mockResolvedValueOnce(null).mockResolvedValue("data:image/png;base64,AA==");
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "Ochre coat", primaryPrompt: "Fog at the pier", negativeTags: "" });
    io.generateSceneImage.mockResolvedValue("data:image/png;base64,Ag==");
    await paintScene({ ...settings, ...opening, session: read(), read, update });
    const { sceneImageId, scenePrompt } = read().activeMessages[0];
    expect(sceneImageId).toEqual(expect.any(String));
    expect(scenePrompt).toContain("Fog at the pier");
    expect(scenePrompt).toContain("prior campaign scene art");
    expect(io.generateSceneImage.mock.calls[0][0].referenceImages).toHaveLength(2);
    expect(io.saveSceneImage).toHaveBeenCalledWith(sceneImageId, "data:image/png;base64,Ag==");
    expect(read().recentSceneImageIds).toHaveLength(3);
    io.saveSceneImage.mockImplementationOnce(async () => {
      update((session) => ({ ...session, activeMessages: [] }));
    });
    await paintScene({ ...settings, ...opening, session: read(), read, update });
    expect(io.deleteSceneImages).toHaveBeenLastCalledWith([io.saveSceneImage.mock.calls[1][0]]);
  });

  it("leaves an existing painting alone if image generation fails", async () => {
    const { read, update } = fixture();
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    update((session) => ({ ...session, activeMessages: [{ ...opening.message, sceneImageId: "previous" }] }));
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Fog", negativeTags: "" });
    io.generateSceneImage.mockRejectedValue(new Error("Paid tier required"));
    await expect(paintScene({ ...settings, ...opening, read, update })).rejects.toThrow("Paid tier required");
    expect(read().activeMessages[0].sceneImageId).toBe("previous");
    expect(io.saveSceneImage).not.toHaveBeenCalled();
  });

  it("paints a scene without generating missing character portraits when automatic portraits are disabled", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] };
    const message = {
      id: "gm", role: "gm" as const, turnNumber: 1, rawText: "raw", createdAt: "",
      prose: "Mara Vale waits on the pier.",
    };
    update((session) => ({ ...session, characterFacts: [mara], activeMessages: [message] }));
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Mara Vale on the pier", negativeTags: "" });
    io.generateSceneImage.mockResolvedValue("data:image/png;base64,Ag==");
    await paintScene({ ...settings, session: read(), message, read, update, autoCharacterPortraits: false });
    expect(io.generateReferencePortrait).not.toHaveBeenCalled();
    expect(io.generateSceneImage).toHaveBeenCalledWith(expect.objectContaining({ referenceImages: [] }));
    expect(read().activeMessages[0].sceneImageId).toEqual(expect.any(String));
  });

  it("re-reads the automatic scene toggle before starting paid image generation", async () => {
    const { read, update } = fixture();
    const mara = { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] };
    let enabled = true;
    const message = {
      id: "gm", role: "gm" as const, turnNumber: 1, rawText: "raw", createdAt: "",
      prose: "Mara Vale watches fog cover the pier.",
    };
    update((session) => ({ ...session, characterFacts: [mara], activeMessages: [message] }));
    io.directSceneImagePrompt.mockImplementation(async () => {
      enabled = false;
      return { ledger: "", primaryPrompt: "Mara Vale in fog on the pier", negativeTags: "" };
    });
    await paintScene({ ...settings, session: read(), message, read, update, autoSceneImages: () => enabled });
    expect(io.generateReferencePortrait).not.toHaveBeenCalled();
    expect(io.generateSceneImage).not.toHaveBeenCalled();
    expect(read().activeMessages[0].sceneImageId).toBeUndefined();
  });
});

describe("character portraits", () => {
  const mara = { id: "mara", name: "Mara Vale", visualAnchor: "A brass ring", knownFacts: [], ignorantOf: [] };
  const portrait = "data:image/png;base64,Ag==";

  it("keeps the player reference and creates appearing NPC portraits before generating the scene", async () => {
    const { read, update } = fixture();
    const pc = { id: "pc", name: "Courier", isPlayer: true, knownFacts: [], ignorantOf: [], visualAnchor: "Green scarf", referenceImageId: "pc-ref" };
    const sal = { id: "sal", name: "Sal", role: "Shopkeeper", knownFacts: [], ignorantOf: [] };
    const absent = { ...sal, id: "al", name: "Al" };
    update((session) => ({ ...session, characterFacts: [pc, mara, sal, absent], recentSceneImageIds: ["past"] }));
    io.streamNarration.mockResolvedValue("Mara follows Sal through the doorway.");
    io.extractLedgerUpdate.mockResolvedValue({});
    const salImage = "data:image/png;base64,Aw==";
    io.generateReferencePortrait.mockImplementation(async ({ subject }) => subject.name === "Sal" ? salImage : portrait);
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    expect(read().characterFacts[0]).toMatchObject({ isPlayer: true, referenceImageId: "pc-ref", visualAnchor: "Green scarf" });
    const pcImage = "data:image/png;base64,AQ==";
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Inside the doorway", negativeTags: "" });
    io.loadSceneImage.mockImplementation(async (id: string) => id === "pc-ref" ? pcImage
      : io.saveSceneImage.mock.calls.find(([saved]) => saved === id)?.[1] ?? null);
    io.generateSceneImage.mockImplementation(async () => {
      expect(read().characterFacts.filter(({ referenceImageId }) => referenceImageId)).toHaveLength(3);
      return portrait;
    });
    await paintScene({ ...settings, ...opening, read, update });
    expect(io.generateReferencePortrait).toHaveBeenCalledTimes(2);
    expect(io.generateReferencePortrait).toHaveBeenCalledWith(expect.objectContaining({
      subject: expect.objectContaining({ name: "Sal", role: "Shopkeeper", scene: opening.message.prose }),
    }));
    expect(io.generateSceneImage).toHaveBeenCalledWith(expect.objectContaining({ referenceImages: [pcImage, portrait, salImage] }));
    expect(io.loadSceneImage).toHaveBeenCalledWith("past");
  });

  it("dedupes concurrent automatic and manual portrait generation for one character", async () => {
    const { read, update } = fixture();
    const character = { ...mara, id: "dedupe-mara" };
    update((session) => ({ ...session, characterFacts: [character] }));
    let finish!: (image: string) => void;
    io.generateReferencePortrait.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
    const access = { ...settings, read, update };
    const automatic = ensureCharacterPortrait("s", character, "Mara waits", access);
    const manual = ensureCharacterPortrait("s", character, "Mara waits", access, undefined, true);
    expect(manual).toBe(automatic);
    finish(portrait);
    await expect(automatic).resolves.toBe(true);
    expect(io.generateReferencePortrait).toHaveBeenCalledTimes(1);
    expect(read().characterFacts[0].referenceImageId).toEqual(expect.any(String));
  });

  it("removes hidden dialogue metadata from scene-based portrait prompts", async () => {
    const { read, update } = fixture();
    const character = { ...mara, visualAnchor: undefined };
    update((session) => ({ ...session, characterFacts: [character] }));
    io.generateReferencePortrait.mockResolvedValue(portrait);
    await expect(ensureCharacterPortrait("s", character, '<speech speaker="Mara Vale">“I wait.”</speech> Mara waits.', { ...settings, read, update })).resolves.toBe(true);
    const subject = io.generateReferencePortrait.mock.lastCall?.[0].subject;
    expect(subject.scene).toBe('“I wait.” Mara waits.');
    expect(subject.scene).not.toContain("speech");
  });

  it("continues scene art when generating an NPC portrait fails and falls back to scene art", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [mara], recentSceneImageIds: ["past"] }));
    io.extractLedgerUpdate.mockResolvedValue({});
    io.generateReferencePortrait.mockRejectedValue(new Error("Portrait unavailable"));
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Mara Vale on the pier", negativeTags: "" });
    io.loadSceneImage.mockResolvedValue(portrait);
    io.generateSceneImage.mockResolvedValue(portrait);
    await paintScene({ ...settings, ...opening, read, update });
    await paintScene({ ...settings, ...opening, read, update });
    expect(read().characterFacts[0].referenceImageId).toBeUndefined();
    expect(io.generateReferencePortrait).toHaveBeenCalledTimes(1);
    expect(io.generateSceneImage).toHaveBeenCalledWith(expect.objectContaining({ referenceImages: [portrait] }));
  });

  it("passes every available scene character portrait before style references and caps references at the image API limit", async () => {
    const { read, update } = fixture();
    const cast = Array.from({ length: 15 }, (_, index) => ({
      id: `npc-${index + 1}`, name: `NPC ${index + 1}`, knownFacts: [], ignorantOf: [],
      visualAnchor: `Anchor ${index + 1}`, referenceImageId: `ref-${index + 1}`,
    }));
    const message = {
      id: "gm", role: "gm" as const, turnNumber: 1, rawText: "raw", createdAt: "",
      prose: cast.map(({ name }) => name).join(" gathers. ") + " gathers.",
    };
    update((session) => ({ ...session, characterFacts: cast, activeMessages: [message], recentSceneImageIds: ["style"] }));
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "A crowded negotiation", negativeTags: "" });
    io.loadSceneImage.mockImplementation(async (id: string) => `image-${id}`);
    io.generateSceneImage.mockResolvedValue(portrait);
    await paintScene({ ...settings, session: read(), message, read, update });
    const request = io.generateSceneImage.mock.lastCall?.[0];
    expect(request.referenceImages).toHaveLength(14);
    expect(request.referenceImages).not.toContain("image-style");
    expect(request.primaryPrompt).toContain("Anchor 14");
    expect(request.primaryPrompt).not.toContain("Anchor 15");
  });

  it("retains locally saved portraits through ledger refresh and uses available portraits alongside recent scene art", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref" }], recentSceneImageIds: ["recent"] }));
    io.extractLedgerUpdate.mockResolvedValue({});
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    expect(read().characterFacts[0].referenceImageId).toBe("mara-ref");
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Mara Vale at the pier", negativeTags: "" });
    io.loadSceneImage.mockImplementation(async (id: string) => id === "mara-ref" ? portrait : "data:image/png;base64,Aw==");
    io.generateSceneImage.mockResolvedValue(portrait);
    await paintScene({ ...settings, ...opening, read, update });
    expect(io.generateSceneImage).toHaveBeenCalledWith(expect.objectContaining({
      referenceImages: [portrait, "data:image/png;base64,Aw=="],
      primaryPrompt: expect.stringContaining("Reference image 1: appearance of Mara Vale"),
    }));
    expect(ownedImageIds(read())).toContain("mara-ref");
  });

  it("lets a player-set style contract win over reference medium matching", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref" }], recentSceneImageIds: ["recent"] }));
    io.extractLedgerUpdate.mockResolvedValue({});
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "Mara Vale at the pier", negativeTags: "" });
    io.loadSceneImage.mockImplementation(async (id: string) => id === "mara-ref" ? portrait : "data:image/png;base64,Aw==");
    io.generateSceneImage.mockResolvedValue(portrait);
    io.loadUiConfig.mockReturnValue({ imageStyleContract: "Ink-wash woodcut prints." });
    await paintScene({ ...settings, ...opening, read, update });
    const prompt = io.generateSceneImage.mock.lastCall?.[0].primaryPrompt as string;
    expect(prompt).toContain("the style instruction wins over medium continuity");
    expect(prompt).not.toContain("painted by the same hand");
    expect(prompt).not.toContain("consistent medium, palette, lighting");
    io.loadUiConfig.mockReturnValue({});
    await paintScene({ ...settings, ...opening, read, update });
    expect(io.generateSceneImage.mock.lastCall?.[0].primaryPrompt as string).toContain("painted by the same hand");
  });

  it("replaces one portrait, deletes the old ID, and discards an image if the character disappears during save", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "previous" }] }));
    await setCharacterPortrait({ read, update, characterId: "mara", load: async () => portrait });
    const newId = read().characterFacts[0].referenceImageId;
    expect(io.saveSceneImage).toHaveBeenCalledWith(newId, portrait);
    expect(io.deleteSceneImages).toHaveBeenLastCalledWith(["previous"]);
    await expect(setCharacterPortrait({ read, update, characterId: "missing", load: async () => portrait })).resolves.toBe(false);
    io.saveSceneImage.mockImplementationOnce(async () => {
      update((session) => ({ ...session, characterFacts: [] }));
    });
    await expect(setCharacterPortrait({ read, update, characterId: "mara", load: async () => portrait })).resolves.toBe(false);
    expect(io.deleteSceneImages).toHaveBeenLastCalledWith([io.saveSceneImage.mock.calls[1][0]]);
  });
});

describe("turnaround reference views", () => {
  const mara = { id: "mara", name: "Mara Vale", visualAnchor: "A brass ring", knownFacts: [], ignorantOf: [] };
  const portrait = "data:image/png;base64,Ag==";
  const views = ["data:image/png;base64,Rg==", "data:image/png;base64,RnM=", "data:image/png;base64,c2I="];

  it("generates three views, stores them in fixed order, and requires a portrait", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref" }] }));
    io.loadSceneImage.mockImplementation(async (id: string) => id === "mara-ref" ? portrait : null);
    io.generateTurnaroundReferences.mockResolvedValue(views);
    const generated = await generateCharacterTurnarounds({
      read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" },
    });
    expect(generated).toBe(true);
    expect(io.generateTurnaroundReferences).toHaveBeenCalledWith(expect.objectContaining({ portrait }));
    const ids = read().characterFacts[0].turnaroundImageIds;
    expect(ids).toHaveLength(3);
    expect(io.saveSceneImage).toHaveBeenCalledTimes(3);
    expect(ids![0]).not.toBe(ids![1]);
    // fixed order is preserved
    expect(io.saveSceneImage.mock.calls.map(([id]) => id)).toEqual(ids);
    // no portrait → nothing to anchor identity to
    update((session) => ({ ...session, characterFacts: [{ ...mara }] }));
    await expect(generateCharacterTurnarounds({
      read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" },
    })).resolves.toBe(false);
  });

  it("publishes in-flight state until the generated views have been stored", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref" }] }));
    io.loadSceneImage.mockResolvedValue(portrait);
    let resolveViews: ((value: string[]) => void) | undefined;
    io.generateTurnaroundReferences.mockImplementationOnce(() => new Promise((resolve) => { resolveViews = resolve; }));
    const snapshots: string[][] = [];
    const unsubscribe = subscribeTurnaroundGeneration(() => snapshots.push([...readTurnaroundGeneration()]));
    const generation = generateCharacterTurnarounds({
      read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" },
    });
    const key = turnaroundGenerationKey(read().id, "mara");
    expect(readTurnaroundGeneration()).toContain(key);
    await Promise.resolve();
    await Promise.resolve();
    expect(resolveViews).toBeTypeOf("function");
    resolveViews!(views);
    await expect(generation).resolves.toBe(true);
    expect(readTurnaroundGeneration()).not.toContain(key);
    expect(snapshots[0]).toContain(key);
    expect(snapshots.at(-1)).not.toContain(key);
    unsubscribe();
  });

  it("clears published in-flight state after a generation failure", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref" }] }));
    io.loadSceneImage.mockResolvedValue(portrait);
    io.generateTurnaroundReferences.mockRejectedValueOnce(new Error("queue failed"));
    const key = turnaroundGenerationKey(read().id, "mara");
    await expect(generateCharacterTurnarounds({
      read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" },
    })).rejects.toThrow("queue failed");
    expect(readTurnaroundGeneration()).not.toContain(key);
  });

  it("regeneration orphans the old views and concurrent calls collapse", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref", turnaroundImageIds: ["old-1", "old-2", "old-3"] }] }));
    io.loadSceneImage.mockImplementation(async (id: string) => id === "mara-ref" ? portrait : null);
    io.generateTurnaroundReferences.mockResolvedValue(views);
    let resolveFirst: ((value: string[]) => void) | undefined;
    io.generateTurnaroundReferences.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
    const first = generateCharacterTurnarounds({ read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" } });
    // a second call while the first is in flight collapses to a no-op
    await expect(generateCharacterTurnarounds({ read, update, apiKey: "key", model: "image-model", characterId: "mara", subject: { name: "Mara" } })).resolves.toBe(false);
    resolveFirst!(views);
    await expect(first).resolves.toBe(true);
    expect(io.deleteSceneImages).toHaveBeenCalledWith(["old-1", "old-2", "old-3"]);
  });

  it("replacing a portrait drops turnaround views generated from the old one", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "old-ref", turnaroundImageIds: ["ta-1", "ta-2", "ta-3"] }] }));
    io.loadSceneImage.mockImplementation(async () => null);
    await setCharacterPortrait({ read, update, characterId: "mara", load: async () => portrait });
    const maraAfter = read().characterFacts[0];
    expect(maraAfter.referenceImageId).not.toBe("old-ref");
    expect(maraAfter.turnaroundImageIds).toBeUndefined();
  });

  it("paints scenes from turnaround views instead of the face portrait when present", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, characterFacts: [{ ...mara, referenceImageId: "mara-ref", turnaroundImageIds: ["ta-1", "ta-2", "ta-3"] }] }));
    const loaded: string[] = [];
    io.loadSceneImage.mockImplementation(async (id: string) => { loaded.push(id); return "data:image/png;base64,Aw=="; });
    io.generateSceneImage.mockResolvedValue(portrait);
    io.streamNarration.mockResolvedValue("Mara waits at the pier.");
    io.extractLedgerUpdate.mockResolvedValue({});
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "pier scene", negativeTags: "" });
    const opening = await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!opening) throw new Error("Expected opening scene");
    update((session) => ({ ...session, characterFacts: session.characterFacts.map((c) => c.id === "mara" ? { ...c, referenceImageId: "mara-ref", turnaroundImageIds: ["ta-1", "ta-2", "ta-3"] } : c) }));
    loaded.length = 0;
    await paintScene({ ...settings, ...opening, read, update });
    expect(loaded).toContain("ta-1");
    expect(loaded).toContain("ta-2");
    expect(loaded).toContain("ta-3");
    expect(loaded).not.toContain("mara-ref");
  });
});


function dicePlanFixture(partial: Partial<DiceCheckPlan> = {}): DiceCheckPlan {
  const briefs = { publicSummary: "stake", narrationDetails: "detail" };
  return {
    id: "check-1", campaignId: "campaign-test", turnNumber: 1, playerInput: "I pick the lock", actionSummary: "pick the lock",
    canonicalIntent: "pick the lock with picks",
    checkType: "skill", components: [{ label: "pick the lock", ability: "dex", skill: undefined, difficultyClass: 13, situationalModifier: 0, advantage: "normal" }],
    visibility: "public", reason: "risky",
    outcomes: { criticalSuccess: briefs, success: briefs, mixed: briefs, failure: briefs, criticalFailure: briefs },
    createdAt: new Date().toISOString(), ...partial,
  };
}

describe("dice pipeline", () => {
  it("skips the gate entirely in sandbox mode", async () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, difficulty: "sandbox" }));
    const preparation = await prepareDiceForTurn({ ...settings, session: read(), input: "I jump", update });
    expect(preparation.kind).toBe("no-check");
    expect(io.assessDiceGate).not.toHaveBeenCalled();
  });

  it("persists a pending check when the gate requires one", async () => {
    const { read, update } = fixture();
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(dicePlanFixture());
    const preparation = await prepareDiceForTurn({ ...settings, session: read(), input: "I pick the lock", update });
    expect(preparation.kind).toBe("pending");
    expect(read().pendingDiceCheck?.status).toBe("awaiting-confirmation");
    expect(read().pendingDiceCheck?.plan.playerInput).toBe("I pick the lock");
  });

  it("returns no-check when the gate declines", async () => {
    const { read, update } = fixture();
    io.assessDiceGate.mockResolvedValue({ requiresCheck: false, secret: false, savingThrow: false, passive: false });
    const preparation = await prepareDiceForTurn({ ...settings, session: read(), input: "I sit down", update });
    expect(preparation.kind).toBe("no-check");
    expect(read().pendingDiceCheck).toBeUndefined();
    expect(io.planDiceCheck).not.toHaveBeenCalled();
  });

  it("auto-resolves passive checks without a pending dialog", async () => {
    const { read, update } = fixture();
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: true, savingThrow: false, passive: true });
    io.planDiceCheck.mockResolvedValue(dicePlanFixture({ visibility: "secret" }));
    const preparation = await prepareDiceForTurn({ ...settings, session: read(), input: "I walk in", update });
    expect(preparation.kind).toBe("resolved");
    expect(read().pendingDiceCheck).toBeUndefined();
    expect(read().declinedDiceChecks).toBeUndefined();
  });

  it("seeded retries reproduce the same roll and awaiting-narration reuses it", () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, pendingDiceCheck: { plan: dicePlanFixture(), status: "awaiting-confirmation" } }));
    const first = commitDiceRoll(read(), update);
    expect(first).toBeTruthy();
    expect(read().pendingDiceCheck?.status).toBe("awaiting-narration");
    const second = commitDiceRoll(read(), update);
    expect(second?.roll.componentRolls[0].keptRoll).toBe(first?.roll.componentRolls[0].keptRoll);
    expect(second?.roll.committedAt).toBe(first?.roll.committedAt);
  });

  it("cancel clears only unconfirmed checks", () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    const plan = dicePlanFixture({ playerInput: "Baked action" });
    update((session) => ({
      ...session,
      activeMessages: [anchor],
      pendingDiceCheck: { plan, status: "awaiting-confirmation", typedInput: "I hide under the cloak" },
    }));
    cancelDiceCheck(update);
    expect(read().pendingDiceCheck).toBeUndefined();
    expect(read().declinedDiceChecks).toEqual([{
      anchorMessageId: anchor.id,
      rawInput: "I hide under the cloak",
      typedInput: "I hide under the cloak",
      difficulty: "normal",
      plan,
    }]);

    update((session) => ({
      ...session,
      declinedDiceChecks: [],
      pendingDiceCheck: { plan, status: "awaiting-narration", roll: { componentRolls: [{ naturalRolls: [10], keptRoll: 10, total: 12, success: false, critical: false, fumbled: false }], outcome: "failure", seed: 1, committedAt: "" } },
    }));
    cancelDiceCheck(update);
    expect(read().pendingDiceCheck).toBeDefined();
    expect(read().declinedDiceChecks).toEqual([]);
  });

  it("does not cache a check committed for rolling", () => {
    const { read, update } = fixture();
    update((session) => ({ ...session, pendingDiceCheck: { plan: dicePlanFixture(), status: "awaiting-confirmation" } }));
    commitDiceRoll(read(), update);
    expect(read().pendingDiceCheck?.status).toBe("awaiting-narration");
    expect(read().declinedDiceChecks).toBeUndefined();
  });

  it("caps declined plans at six entries", () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    update((session) => ({
      ...session,
      activeMessages: [anchor],
      declinedDiceChecks: Array.from({ length: 6 }, (_, index) => ({
        anchorMessageId: anchor.id, rawInput: `old choice ${index}`, difficulty: "normal", plan: dicePlanFixture({ id: `old-${index}` }),
      })),
      pendingDiceCheck: { plan: dicePlanFixture({ id: "new" }), status: "awaiting-confirmation" },
    }));
    cancelDiceCheck(update);
    expect(read().declinedDiceChecks).toHaveLength(6);
    expect(read().declinedDiceChecks?.at(-1)?.rawInput).toBe("I pick the lock");
  });

  it("reuses the declined plan for the same normalized choice without asking the gate or planner again", async () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    const plan = dicePlanFixture({ playerInput: "Harry slips beneath the cloak" });
    update((session) => ({ ...session, activeMessages: [anchor] }));
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(plan);

    await prepareDiceForTurn({
      ...settings, session: read(), input: "Harry slips beneath the cloak",
      typedInput: "I hide under the cloak", update,
    });
    cancelDiceCheck(update);
    io.assessDiceGate.mockClear();
    io.planDiceCheck.mockClear();

    const repeated = await prepareDiceForTurn({
      ...settings, session: read(), input: "Harry hides beneath his cloak",
      typedInput: "  I hide\n under the cloak  ", update,
    });

    expect(repeated.kind).toBe("pending");
    if (repeated.kind !== "pending") throw new Error("expected the cached plan to be pending");
    expect(repeated.pending.plan).toBe(plan);
    expect(io.assessDiceGate).not.toHaveBeenCalled();
    expect(io.planDiceCheck).not.toHaveBeenCalled();
    expect(read().declinedDiceChecks).toEqual([]);
  });

  it("preserves typed text when replaying a plan after cancelling it again", async () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    const plan = dicePlanFixture({ id: "rewritten-plan", playerInput: "Y" });
    update((session) => ({ ...session, activeMessages: [anchor] }));
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(plan);

    await prepareDiceForTurn({ ...settings, session: read(), input: "Y", typedInput: "X", update });
    cancelDiceCheck(update);
    expect(read().declinedDiceChecks).toMatchObject([{
      rawInput: "X", typedInput: "X", difficulty: "normal", plan,
    }]);

    io.assessDiceGate.mockClear();
    io.planDiceCheck.mockClear();
    const firstReplay = await prepareDiceForTurn({
      ...settings, session: read(), input: "X", typedInput: "X", update,
    });
    expect(firstReplay.kind).toBe("pending");
    if (firstReplay.kind !== "pending") throw new Error("expected the cached plan to be pending");
    expect(firstReplay.pending).toMatchObject({ plan, typedInput: "X" });
    expect(io.assessDiceGate).not.toHaveBeenCalled();
    expect(io.planDiceCheck).not.toHaveBeenCalled();

    cancelDiceCheck(update);
    expect(read().declinedDiceChecks).toMatchObject([{
      rawInput: "X", typedInput: "X", difficulty: "normal", plan,
    }]);

    const secondReplay = await prepareDiceForTurn({
      ...settings, session: read(), input: "X", typedInput: "X", update,
    });
    expect(secondReplay.kind).toBe("pending");
    if (secondReplay.kind !== "pending") throw new Error("expected the second cached plan to be pending");
    expect(secondReplay.pending).toMatchObject({ plan, typedInput: "X" });
    expect(io.assessDiceGate).not.toHaveBeenCalled();
    expect(io.planDiceCheck).not.toHaveBeenCalled();
  });

  it("does not reuse a declined plan after the session difficulty changes", async () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    const plan = dicePlanFixture({ playerInput: "I hide" });
    update((session) => ({ ...session, difficulty: "hard", activeMessages: [anchor] }));
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(plan);

    await prepareDiceForTurn({ ...settings, session: read(), input: "I hide", update });
    cancelDiceCheck(update);
    expect(read().declinedDiceChecks).toMatchObject([{ rawInput: "I hide", difficulty: "hard", plan }]);

    io.assessDiceGate.mockClear();
    io.planDiceCheck.mockClear();
    update((session) => ({ ...session, difficulty: "easy" }));
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(dicePlanFixture({ id: "easy-plan", playerInput: "I hide" }));

    const preparation = await prepareDiceForTurn({ ...settings, session: read(), input: "I hide", update });

    expect(preparation.kind).toBe("pending");
    expect(io.assessDiceGate).toHaveBeenCalledTimes(1);
    expect(io.planDiceCheck).toHaveBeenCalledTimes(1);
  });

  it("does not reuse a declined plan for different raw text", async () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    const plan = dicePlanFixture({ id: "declined-plan" });
    update((session) => ({
      ...session,
      activeMessages: [anchor],
      declinedDiceChecks: [{ anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal", plan }],
    }));
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true, secret: false, savingThrow: false, passive: false });
    io.planDiceCheck.mockResolvedValue(dicePlanFixture({ id: "new-plan" }));

    const preparation = await prepareDiceForTurn({
      ...settings, session: read(), input: "I read the map", typedInput: "I read the map", update,
    });

    expect(preparation.kind).toBe("pending");
    expect(io.assessDiceGate).toHaveBeenCalledTimes(1);
    expect(io.planDiceCheck).toHaveBeenCalledTimes(1);
  });

  it("drops declined plans when a turn is played or the latest turn is edited", async () => {
    const { read, update } = fixture();
    const anchor = { id: "gm-anchor", role: "gm" as const, turnNumber: 1, rawText: "Fog.", prose: "Fog.", createdAt: "" };
    update((session) => ({
      ...session,
      turnCount: 1,
      activeMessages: [anchor],
      declinedDiceChecks: [{ anchorMessageId: anchor.id, rawInput: "I hide", difficulty: "normal", plan: dicePlanFixture() }],
    }));
    const edited = buildEditedTurnSession(read(), anchor.id, { rawText: "Fog lifts.", prose: "Fog lifts." });
    expect(edited?.session.declinedDiceChecks).toEqual([]);

    await runTurn({
      ...settings, session: read(), read, update, input: "I keep moving", opening: false,
      onProse: vi.fn(), onFactsError: vi.fn(),
    });
    expect(read().declinedDiceChecks).toEqual([]);
  });

  it("runTurn clears the pending check atomically and records a public transcript", async () => {
    const { read, update } = fixture();
    const plan = dicePlanFixture();
    update((session) => ({ ...session, turnCount: 0, pendingDiceCheck: { plan, status: "awaiting-narration", roll: { componentRolls: [{ naturalRolls: [15], keptRoll: 15, total: 17, success: true, critical: false, fumbled: false }], outcome: "success", seed: 1, committedAt: "" } } }));
    const roll = read().pendingDiceCheck?.roll;
    if (!roll) throw new Error("roll missing");
    await runTurn({ ...settings, session: read(), read, update, input: plan.playerInput, opening: false, dice: { plan, roll }, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(read().pendingDiceCheck).toBeUndefined();
    const gm = read().activeMessages.findLast((message) => message.role === "gm");
    expect(gm?.diceCheck).toMatchObject({ actionSummary: "pick the lock", visibility: "public", outcome: "success" });
    expect(io.streamNarration.mock.lastCall?.[0].prompt).toContain("Committed Dice Result");
  });

  it("secret checks hide the numbers in the transcript", async () => {
    const { read, update } = fixture();
    const plan = dicePlanFixture({ visibility: "secret" });
    const roll = { componentRolls: [{ naturalRolls: [4], keptRoll: 4, total: 6, success: false, critical: false, fumbled: false }], outcome: "failure" as const, seed: 1, committedAt: "" };
    await runTurn({ ...settings, session: read(), read, update, input: plan.playerInput, opening: false, dice: { plan, roll }, onProse: vi.fn(), onFactsError: vi.fn() });
    const gm = read().activeMessages.findLast((message) => message.role === "gm");
    // spoiler-facing fields stay absent, but the committed payload is stored regardless of
    // visibility so regeneration can reproduce the exact mechanical frame
    expect(gm?.diceCheck).toMatchObject({ actionSummary: "pick the lock", visibility: "secret" });
    expect(gm?.diceCheck?.outcome).toBeUndefined();
    expect(gm?.diceCheck?.plan).toBeDefined();
    expect(gm?.diceCheck?.roll).toBeDefined();
  });
});

describe("turn branching", () => {
  function branchedSession() {
    const ledger = createEmptyCampaignLedger();
    const memoryBefore = { characterFacts: [], ledger };
    const variants = [
      { rawText: "A", prose: "The door opens quietly.", ledgerPatch: { journal: [{ id: "j-a", kind: "event" as const, text: "door opened quietly", provenance: "observed" as const, locationResolution: "unknown" as const, importance: 1 }] }, createdAt: "t1" },
      { rawText: "B", prose: "The door slams open.", ledgerPatch: { journal: [{ id: "j-b", kind: "event" as const, text: "door slammed", provenance: "observed" as const, locationResolution: "unknown" as const, importance: 2 }] }, createdAt: "t2" },
    ];
    const session: GameSession = {
      id: "s", title: "t", createdAt: "", updatedAt: "", worldPrompt: "w", characterPrompt: "c", difficulty: "normal",
      chapters: [], characterFacts: [], ledger, visualContinuityLedger: "", currentSceneLabel: "The door slams open.",
      pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
      activeMessages: [
        { id: "p1", role: "player", turnNumber: 1, rawText: "open the door", prose: "open the door", createdAt: "t0" },
        {
          id: "g1", role: "gm", turnNumber: 1, rawText: "B", prose: "The door slams open.", createdAt: "t2",
          memoryBefore, variants, canonIndex: 1, ledgerPatch: variants[1].ledgerPatch as never,
        },
      ],
    };
    // the canon's consequences are live in the ledger
    session.ledger = { ...ledger, journal: [{ id: "j-b", turnNumber: 1, kind: "event", text: "door slammed", provenance: "observed", importance: 2, tags: [], active: true, witnessIds: [], informedIds: [], actorIds: [] } as never] };
    return session;
  }

  it("switches canon deterministically, replaying the target variant's extraction", () => {
    const session = branchedSession();
    session.startingRelationshipsDone = true;
    session.declinedDiceChecks = [{ anchorMessageId: "g1", rawInput: "open the door", difficulty: "normal", plan: dicePlanFixture() }];
    const switched = switchTurnVariant({ session, messageId: "g1", canonIndex: 0 });
    expect(switched).not.toBeNull();
    expect(switched!.startingRelationshipsDone).toBe(false);
    expect(switched?.declinedDiceChecks).toEqual([]);
    const message = switched!.activeMessages[1];
    expect(message.prose).toBe("The door opens quietly.");
    expect(message.canonIndex).toBe(0);
    // the ledger now carries variant A's memory, not variant B's
    expect(switched!.ledger.journal.map((entry) => entry.id)).toEqual(["j-a"]);
    // and switching back restores B exactly
    const restored = switchTurnVariant({ session: switched!, messageId: "g1", canonIndex: 1 });
    expect(restored!.activeMessages[1].prose).toBe("The door slams open.");
    expect(restored!.ledger.journal.map((entry) => entry.id)).toEqual(["j-b"]);
  });

  it("restores the prior-tie marker from the pre-turn snapshot when its anchor is regenerated", () => {
    const session = branchedSession();
    const before = { id: "ron", name: "Ron Weasley", knownFacts: [], ignorantOf: [] };
    session.activeMessages[1].memoryBefore = { ...session.activeMessages[1].memoryBefore!, characterFacts: [before] };
    session.characterFacts = [{ ...before, priorTieChecked: true }];
    const regenerated = switchTurnVariant({ session, messageId: "g1", canonIndex: 0 });
    expect(regenerated?.characterFacts[0].priorTieChecked).toBeUndefined();
  });

  it("carries turnaround views and portraits across canon switches", () => {
    const session = branchedSession();
    // the npc existed before the turn (so memoryBefore has them bare), and their references
    // were generated after the turn — surface identity, not a turn outcome
    const bare = { id: "npc1", name: "Vesna", knownFacts: [], ignorantOf: [] };
    const dressed = { ...bare, referenceImageId: "npc-ref", turnaroundImageIds: ["ta-1", "ta-2", "ta-3"] };
    session.activeMessages[1].memoryBefore = { ...session.activeMessages[1].memoryBefore!, characterFacts: [bare] };
    session.characterFacts = [dressed];
    const switched = switchTurnVariant({ session, messageId: "g1", canonIndex: 0 });
    const npc = switched!.characterFacts.find(({ id }) => id === "npc1");
    expect(npc?.referenceImageId).toBe("npc-ref");
    expect(npc?.turnaroundImageIds).toEqual(["ta-1", "ta-2", "ta-3"]);
    // and back again — assets survive both directions
    const restored = switchTurnVariant({ session: switched!, messageId: "g1", canonIndex: 1 });
    expect(restored!.characterFacts[0].turnaroundImageIds).toEqual(["ta-1", "ta-2", "ta-3"]);
  });

  it.each([undefined, "On the pier"])("does not infer a legacy variant's scene from outgoing canon (snapshot %j)", (preTurnScene) => {
    const session = branchedSession();
    const original = session.activeMessages[1];
    original.memoryBefore = { ...original.memoryBefore!, currentSceneLabel: preTurnScene };

    const switched = switchTurnVariant({ session, messageId: "g1", canonIndex: 0 });

    expect(switched?.currentSceneLabel).toBe(preTurnScene ?? "");
    expect(switched?.activeMessages[1].prose).toBe("The door opens quietly.");
  });

  it("rejects invalid navigation targets", () => {
    const session = branchedSession();
    expect(switchTurnVariant({ session, messageId: "g1", canonIndex: 1 })).toBeNull(); // already canon
    expect(switchTurnVariant({ session, messageId: "g1", canonIndex: 5 })).toBeNull();
    expect(switchTurnVariant({ session, messageId: "nope", canonIndex: 0 })).toBeNull();
  });

  it("solidifies canon forever once a new turn writes its memory snapshot", () => {
    const session = branchedSession();
    const solidified = replaceTurnMemorySnapshots(session, "g-next", { characterFacts: [], ledger: session.ledger });
    const message = solidified.activeMessages[1];
    expect(message.variants).toBeUndefined();
    expect(message.canonIndex).toBeUndefined();
    expect(message.ledgerPatch).toBeUndefined();
    expect(switchTurnVariant({ session: solidified, messageId: "g1", canonIndex: 0 })).toBeNull();
  });

  it("drops pending thoughts when the original turn changes during regeneration", async () => {
    const { read, update } = fixture();
    const player = { id: "player", name: "Sabine", isPlayer: true, knownFacts: [], ignorantOf: [] };
    const ledger = createEmptyCampaignLedger();
    const playerMessage = {
      id: "p1", role: "player" as const, turnNumber: 1, rawText: "I wait.",
      prose: "I wait.", createdAt: "before",
    };
    const original = {
      id: "g1", role: "gm" as const, turnNumber: 1, rawText: "The door opens.",
      prose: "The door opens.", createdAt: "before", memoryBefore: { characterFacts: [player], ledger },
    };
    update((session) => ({ ...session, turnCount: 1, characterFacts: [player], ledger, activeMessages: [playerMessage, original] }));
    const narration = '<gm_tick>private</gm_tick><thought character="Mirela">Not yet.</thought> The door opens.';
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(narration);
      return narration;
    });
    io.extractLedgerUpdate.mockImplementationOnce(async () => {
      update((session) => ({
        ...session,
        activeMessages: session.activeMessages.map((message) => message.id === "g1"
          ? { ...message, rawText: "A newer regeneration.", prose: "A newer regeneration.", createdAt: "after" }
          : message),
      }));
      return { characters: [{ id: "mirela", name: "Mirela" }] };
    });

    const result = await regenerateTurn({
      ...settings, session: read(), messageId: "g1", read, update,
      onProse: vi.fn(), onFactsError: vi.fn(),
    });

    expect(result).toBeNull();
    const regeneratedMessage = read().activeMessages.find(({ role }) => role === "gm");
    expect(regeneratedMessage).toMatchObject({ rawText: "A newer regeneration.", prose: "A newer regeneration." });
    expect(regeneratedMessage?.inlineThoughts).toBeUndefined();
    expect(read().characterFacts.some(({ id }) => id === "mirela")).toBe(false);
  });

  it("legacy turns without a captured patch regenerate in place — never into unrestorable branches", async () => {
    const { read, update } = fixture();
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    io.streamNarration.mockImplementation(async () => "The door creaks open.");
    await runTurn({ ...settings, session: read(), read, update, input: "open the door", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    // simulate a pre-branching save: snapshot present, patch absent
    update((session) => ({
      ...session,
      activeMessages: session.activeMessages.map((entry) => ({ ...entry, ledgerPatch: undefined })),
    }));
    const original = read().activeMessages.filter((message) => message.role === "gm").at(-1)!;
    io.streamNarration.mockImplementation(async () => "A different telling.");
    const { regenerateTurn } = await import("./turnPipeline");
    await regenerateTurn({ ...settings, session: read(), messageId: original.id, read, update, onProse: vi.fn(), onFactsError: vi.fn() });
    const regenerated = read().activeMessages.filter((message) => message.role === "gm").at(-1)!;
    expect(regenerated.prose).toBe("A different telling.");
    expect(regenerated.variants).toBeUndefined();
    // but the regenerated canon now carries its patch, so the NEXT regeneration branches
    io.streamNarration.mockImplementation(async () => "A third telling.");
    await regenerateTurn({ ...settings, session: read(), messageId: original.id, read, update, onProse: vi.fn(), onFactsError: vi.fn() });
    expect(read().activeMessages.filter((message) => message.role === "gm").at(-1)!.variants?.length).toBe(2);
  });

  it("regeneration never shows the original narration to the narrator", async () => {
    const { read, update } = fixture();
    await runTurn({ ...settings, session: read(), read, update, input: "", opening: true, onProse: vi.fn(), onFactsError: vi.fn() });
    io.streamNarration.mockImplementation(async () => "The door creaks open.");
    await runTurn({ ...settings, session: read(), read, update, input: "open the door", opening: false, onProse: vi.fn(), onFactsError: vi.fn() });
    const original = read().activeMessages.filter((message) => message.role === "gm").at(-1)!;
    expect(original.prose).toBe("The door creaks open.");
    io.streamNarration.mockClear();
    io.streamNarration.mockImplementation(async () => "A different telling.");
    const { regenerateTurn } = await import("./turnPipeline");
    await regenerateTurn({ ...settings, session: read(), messageId: original.id, read, update, onProse: vi.fn(), onFactsError: vi.fn() });
    const prompt = io.streamNarration.mock.lastCall?.[0].prompt ?? "";
    expect(prompt).not.toContain("The door creaks open.");
    // the regenerated turn is branched: the original survives as a navigable variant
    const regenerated = read().activeMessages.filter((message) => message.role === "gm").at(-1)!;
    expect(regenerated.prose).toBe("A different telling.");
    expect(regenerated.variants?.length).toBe(2);
    expect(regenerated.canonIndex).toBe(1);
    expect(regenerated.variants?.[0].prose).toBe("The door creaks open.");
  });

  it.each(["semantic", "fallback"])("recalls only pre-turn state with %s recall", async (recallMode) => {
    const access = fixture();
    const { read } = access;
    const handlers = { onProse: vi.fn(), onFactsError: vi.fn(), onRetry: vi.fn() };
    const args = { ...settings, ...access, ...handlers };
    const remembered = { kind: "event", provenance: "observed", locationResolution: "unknown", importance: 3, tags: ["brass key"] };
    io.extractLedgerUpdate.mockResolvedValueOnce({ journal: [{ ...remembered, id: "kept", text: "The brass key came from the locksmith." }] });
    await runTurn({ ...args, session: read(), input: "", opening: true });
    const before = read();
    io.extractLedgerUpdate.mockResolvedValueOnce({
      characters: [{ id: "discarded-witness", name: "Discarded witness" }],
      journal: [{ ...remembered, id: "discarded", text: "Discarded outcome with the brass key." }],
    });
    io.evaluateTurnDecisions.mockResolvedValueOnce({ sceneChanged: true });
    io.streamNarration.mockResolvedValueOnce("Discarded scene by the brass vault.");
    await runTurn({ ...args, session: read(), input: "I inspect the brass key", opening: false });
    expect(read().ledger.journal.map(({ id }) => id)).toEqual(["kept", "discarded"]);
    expect(read().characterFacts.map(({ id }) => id)).toContain("discarded-witness");
    expect(read().currentSceneLabel).toBe("Discarded scene by the brass vault.");
    if (recallMode === "fallback") {
      io.recallNarrationJournalMemories.mockRejectedValueOnce(new Error("Recall offline")).mockRejectedValueOnce(new Error("Recall offline"));
    } else io.recallNarrationJournalMemories.mockImplementationOnce(async ({ session }) => ({ memories: session.ledger.journal }));
    const original = read().activeMessages.at(-1)!;

    await regenerateTurn({ ...args, session: read(), messageId: original.id });

    const recalled = io.recallNarrationJournalMemories.mock.lastCall?.[0].session;
    expect(recalled.ledger).toEqual(before.ledger);
    expect(recalled.characterFacts).toEqual(before.characterFacts);
    expect(recalled.currentSceneLabel).toBe(before.currentSceneLabel);
    expect(recalled.activeMessages.map(({ id }: { id: string }) => id)).not.toContain(original.id);
    const prompt = io.streamNarration.mock.lastCall?.[0].prompt;
    expect(prompt).toContain("The brass key came from the locksmith.");
    expect(prompt).not.toMatch(/Discarded outcome|Discarded scene|Discarded witness/);
    expect(read().currentSceneLabel).toBe(before.currentSceneLabel);
    expect(io.evaluateTurnDecisions.mock.lastCall?.[0].previousScene).toBe(before.currentSceneLabel);
    if (recallMode === "fallback") expect(handlers.onRetry).toHaveBeenCalled();
    expect(read().turnCount).toBe(2);
  });

  function branchedDiceTurn() {
    const access = fixture();
    const session = branchedSession();
    const plan = dicePlanFixture();
    const roll = rollDiceCheck(plan, playerMechanics(session), () => 0.1, "original");
    session.activeMessages[0].typedInput = "I pick the lock";
    session.activeMessages[1].diceCheck = { actionSummary: plan.actionSummary, visibility: plan.visibility, outcome: roll.outcome, plan, roll };
    access.update(() => session);
    return { ...settings, ...access, session, messageId: "g1", onProse: vi.fn(), onFactsError: vi.fn() };
  }

  it.each(["narration", "extraction"])("keeps the original input, branches, replay patch and dice when edited regeneration fails in %s", async (stage) => {
    const args = branchedDiceTurn();
    io.assessDiceGate.mockResolvedValue({ requiresCheck: false });
    if (stage === "narration") io.streamNarration.mockRejectedValueOnce(new Error("offline"));
    else io.extractLedgerUpdate.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));

    await expect(regenerateTurn({ ...args, editedPlayerText: "I knock instead" })).rejects.toThrow("offline");

    expect(args.read()).toBe(args.session);
  });

  it("re-plans and rolls a changed action against pre-turn state and commits it with the new narration", async () => {
    const args = branchedDiceTurn();
    args.session.activeMessages.unshift({
      id: "prior-gm", role: "gm", turnNumber: 0, rawText: "Earlier.", prose: "Earlier.",
      vectors: ["Harry draws his wand and fires at Carrow", "Harry draws his wand", "Harry hides"], createdAt: "prior",
    });
    const plan = dicePlanFixture({ id: "new-check", playerInput: "Pry the window", canonicalIntent: "pry the window with a crowbar" });
    io.bakePlayerAction.mockResolvedValueOnce(plan.playerInput);
    io.assessDiceGate.mockResolvedValue({ requiresCheck: true });
    io.planDiceCheck.mockResolvedValueOnce(plan);
    io.streamNarration.mockImplementationOnce(async () => {
      expect(args.read()).toBe(args.session);
      return "The window gives way.";
    });

    await regenerateTurn({ ...args, editedPlayerText: "I pry the window" });

    const [priorGm, player, gm] = args.read().activeMessages;
    expect(priorGm?.id).toBe("prior-gm");
    expect(player).toMatchObject({ rawText: plan.playerInput, prose: plan.playerInput, typedInput: "I pry the window" });
    expect(gm).toMatchObject({ prose: "The window gives way.", diceCheck: { plan, roll: { componentRolls: [expect.anything()] } } });
    expect(gm.diceCheck?.roll).not.toEqual(args.session.activeMessages[2].diceCheck?.roll);
    expect(gm.variants).toBeUndefined();
    expect(gm.canonIndex).toBeUndefined();
    expect(gm.ledgerPatch).toEqual({});
    expect(args.read().ledger.journal).toEqual([]);
    expect(io.bakePlayerAction).toHaveBeenCalledWith(expect.objectContaining({
      suggestedActions: ["Harry draws his wand", "Harry hides"],
    }));
    expect(io.planDiceCheck).toHaveBeenCalledWith(expect.objectContaining({
      playerInput: plan.playerInput, turnNumber: 1,
      session: expect.objectContaining({
        ledger: args.session.activeMessages[2]?.memoryBefore?.ledger,
        activeMessages: [expect.objectContaining({ id: "prior-gm" })],
        turnCount: 0,
      }),
    }));
    const prompt = io.streamNarration.mock.lastCall?.[0].prompt;
    expect(prompt).toContain(plan.canonicalIntent);
    expect(prompt).not.toContain("pick the lock with picks");
  });

  it("drops the old check when the edited action does not need dice", async () => {
    const args = branchedDiceTurn();
    io.assessDiceGate.mockResolvedValue({ requiresCheck: false });
    await regenerateTurn({ ...args, editedPlayerText: "I wait" });
    expect(args.read().activeMessages[1].diceCheck).toBeUndefined();
    expect(io.planDiceCheck).not.toHaveBeenCalled();
    expect(io.streamNarration.mock.lastCall?.[0].prompt).not.toContain("Committed Dice Result");
  });

  it.each(["I pick the lock", "  I pick the lock  "])("preserves committed dice, baked input, and branches for unchanged edit %j", async (editedPlayerText) => {
    const args = branchedDiceTurn();
    const original = args.session.activeMessages[1];
    Object.assign(original, { sceneImageId: "original-art", scenePrompt: "The door" });
    await regenerateTurn({ ...args, editedPlayerText });
    expect(args.read().activeMessages[0]).toBe(args.session.activeMessages[0]);
    const gm = args.read().activeMessages[1];
    expect(gm.diceCheck).toBe(original.diceCheck);
    expect(gm.variants).toHaveLength(3);
    expect(gm.variants?.[1]).toMatchObject({ sceneImageId: "original-art", scenePrompt: "The door" });
    expect(gm.canonIndex).toBe(2);
    expect(ownedImageIds(args.read())).toContain("original-art");
    expect(io.deleteSceneImages).not.toHaveBeenCalled();
    expect(io.assessDiceGate).not.toHaveBeenCalled();
    expect(io.bakePlayerAction).not.toHaveBeenCalled();
    expect(io.streamNarration.mock.lastCall?.[0].prompt).toContain("pick the lock with picks");
  });

  it("does not start regeneration for a blank input edit", async () => {
    const args = branchedDiceTurn();
    await expect(regenerateTurn({ ...args, editedPlayerText: "  " })).resolves.toBeNull();
    expect(args.read()).toBe(args.session);
    expect(io.recallNarrationJournalMemories).not.toHaveBeenCalled();
  });

  it("isolates branch art, including an in-flight paint after a same-prose variant switch", async () => {
    const { read, update } = fixture();
    const session = branchedSession();
    Object.assign(session.activeMessages[1], { sceneImageId: "old-art", scenePrompt: "Old direction" });
    session.recentSceneImageIds = ["old-art"];
    update(() => session);
    io.streamNarration.mockResolvedValueOnce(session.activeMessages[1].prose);
    const result = await regenerateTurn({ ...settings, session, messageId: "g1", read, update, onProse: vi.fn(), onFactsError: vi.fn() });
    if (!result || typeof result === "string") throw new Error("Expected regenerated scene");
    const regenerated = read().activeMessages[1];
    expect(regenerated.sceneImageId).toBeUndefined();
    expect(regenerated.scenePrompt).toBeUndefined();
    expect(regenerated.variants?.[1]).toMatchObject({ sceneImageId: "old-art", scenePrompt: "Old direction" });
    expect(ownedImageIds(read())).toContain("old-art");
    expect(read().recentSceneImageIds).not.toContain("old-art");
    expect(io.deleteSceneImages).not.toHaveBeenCalled();

    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "New direction", negativeTags: "" });
    io.generateSceneImage.mockResolvedValue("data:image/png;base64,Ag==");
    io.saveSceneImage.mockImplementationOnce(async () => {
      update((current) => switchTurnVariant({ session: current, messageId: "g1", canonIndex: 1 }));
    });
    await paintScene({ ...settings, ...result, read, update });
    expect(read().activeMessages[1]).toMatchObject({ sceneImageId: "old-art", scenePrompt: "Old direction" });
    expect(io.deleteSceneImages).toHaveBeenCalledWith([io.saveSceneImage.mock.calls[0][0]]);

    update((current) => switchTurnVariant({ session: current, messageId: "g1", canonIndex: 2 }));
    await paintScene({ ...settings, ...result, session: read(), read, update });
    const { sceneImageId, scenePrompt, variants } = read().activeMessages[1];
    expect(sceneImageId).toEqual(expect.any(String));
    expect(scenePrompt).toContain("New direction");
    expect(variants?.[2]).toMatchObject({ sceneImageId, scenePrompt });
    update((current) => switchTurnVariant({ session: current, messageId: "g1", canonIndex: 1 }));
    expect(read().activeMessages[1].sceneImageId).toBe("old-art");
    update((current) => switchTurnVariant({ session: current, messageId: "g1", canonIndex: 2 }));
    expect(read().activeMessages[1].sceneImageId).toBe(sceneImageId);
  });

  it("attaches in-flight art to the same canon after its variants are solidified", async () => {
    const { read, update } = fixture();
    const session = switchTurnVariant({ session: branchedSession(), messageId: "g1", canonIndex: 0 })!;
    update(() => session);
    const message = session.activeMessages[1];
    io.directSceneImagePrompt.mockResolvedValue({ ledger: "", primaryPrompt: "A quiet doorway", negativeTags: "" });
    io.generateSceneImage.mockResolvedValue("data:image/png;base64,Ag==");
    io.saveSceneImage.mockImplementationOnce(async () => {
      update((current) => replaceTurnMemorySnapshots(current, "g-next", { characterFacts: [], ledger: current.ledger }));
    });

    await paintScene({ ...settings, session, message, read, update });

    const solidified = read().activeMessages[1];
    expect(solidified.variants).toBeUndefined();
    expect(solidified.sceneImageId).toBe(io.saveSceneImage.mock.calls[0][0]);
    expect(solidified.scenePrompt).toContain("A quiet doorway");
    expect(io.deleteSceneImages).not.toHaveBeenCalled();
  });
});

describe("starting relationship inference", () => {
  const openingMessage = { id: "opening", role: "gm" as const, turnNumber: 1, rawText: "Ari enters.", prose: "Ari enters.", createdAt: "opening" };
  const player = { id: "ari", name: "Ari Vance", isPlayer: true, knownFacts: [], ignorantOf: [] };
  const npc = { id: "mara", name: "Mara Vale", role: "innkeeper", knownFacts: [], ignorantOf: [] };

  function openingAccess(withNpc = true) {
    const access = fixture();
    access.update((current) => ({
      ...current, turnCount: 1, activeMessages: [openingMessage],
      characterFacts: withNpc ? [player, npc] : [player],
    }));
    return access;
  }

  it("applies nonzero axes as a relationship journal entry and runs once", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValueOnce([{
      characterId: "mara", history: "Mara and Ari are estranged sisters.", trust: 3, warmth: 0, respect: -3,
    }]);
    const run = () => inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    await run();
    await run();
    expect(io.inferStartingRelationships).toHaveBeenCalledTimes(1);
    expect(access.read().startingRelationshipsDone).toBe(true);
    expect(access.read().characterFacts.find(({ id }) => id === "mara")?.priorTieChecked).toBe(true);
    expect(access.read().ledger.journal).toHaveLength(1);
    expect(access.read().ledger.journal[0]).toMatchObject({
      kind: "relationship", provenance: "world", text: "Mara and Ari are estranged sisters.",
      importance: 3, witnessIds: [], informedIds: ["mara"], tags: ["mara vale", "relationship"],
      turnNumber: 1,
      socialImpact: { targets: [{ id: "mara", trust: 4, respectFear: -4 }] },
    });
    expect(access.read().activeMessages[0].ledgerPatch?.journal?.[0]).toMatchObject({ locationResolution: "unknown" });
  });

  it("keeps defining starting ties at a full warmth tier under the 25-point scale", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValueOnce([{
      characterId: "mara", history: "Mara and Ari are lifelong friends.", trust: -2, warmth: 2, respect: 0,
    }]);
    await inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });

    expect(access.read().ledger.journal[0].socialImpact?.targets).toEqual([
      { id: "mara", trust: -4, warmth: 4 },
    ]);
    const report = deriveRelationship({ ledger: access.read().ledger }, "mara");
    expect(report.tiers.warmth).toMatchObject({ tier: 1, points: 0, key: "friendly", label: "Friendly" });
    expect(report.tiers.trust).toMatchObject({ tier: 0, points: -100, key: "hostile", label: "Hostile" });
  });

  it("skips a blank history when all relationship axes are zero", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValueOnce([{ characterId: "mara", history: " ", trust: 0, warmth: 0, respect: 0 }]);
    await inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    expect(access.read().ledger.journal).toEqual([]);
    expect(access.read().startingRelationshipsDone).toBe(true);
  });

  it("does not call the model without NPCs and contains background failure", async () => {
    const empty = openingAccess(false);
    await inferStartingRelationshipsInBackground({ ...settings, session: empty.read(), ...empty });
    expect(io.inferStartingRelationships).not.toHaveBeenCalled();

    const access = openingAccess();
    io.inferStartingRelationships.mockRejectedValueOnce(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access })).resolves.toBeUndefined();
    expect(access.read().turnCount).toBe(1);
    expect(access.read().ledger.journal).toEqual([]);
    expect(access.read().startingRelationshipsDone).toBeUndefined();
    expect(warn).toHaveBeenCalledWith("Starting relationship inference failed", expect.any(Error));
    warn.mockRestore();
  });

  it("keeps completion unset while inference is pending and retries after a reload", async () => {
    const access = openingAccess();
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferStartingRelationships
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([]);
    const inFlight = inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    expect(access.read().startingRelationshipsDone).toBeUndefined();

    await vi.resetModules();
    const reloaded = await import("./turnPipeline");
    await reloaded.inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });

    expect(io.inferStartingRelationships).toHaveBeenCalledTimes(2);
    expect(access.read().startingRelationshipsDone).toBe(true);
    finish([]);
    await inFlight;
  });

  it("deduplicates concurrent inference for the same opening", async () => {
    const access = openingAccess();
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferStartingRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const input = { ...settings, session: access.read(), ...access };
    const first = inferStartingRelationshipsInBackground(input);
    const second = inferStartingRelationshipsInBackground(input);

    expect(io.inferStartingRelationships).toHaveBeenCalledTimes(1);
    expect(access.read().startingRelationshipsDone).toBeUndefined();
    finish([{ characterId: "mara", history: "Mara is Ari's sister.", trust: 1, warmth: 1, respect: 0 }]);
    await Promise.all([first, second]);

    expect(access.read().ledger.journal).toHaveLength(1);
    expect(access.read().startingRelationshipsDone).toBe(true);
  });

  it("does not apply a relationship for an unknown character", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValueOnce([{
      characterId: "unknown", history: "Someone is Ari's sister.", trust: 1, warmth: 1, respect: 1,
    }]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    expect(access.read().ledger.journal).toEqual([]);
    expect(warn).toHaveBeenCalledWith("Starting relationship inference failed", expect.any(Error));
    warn.mockRestore();
  });

  it("records rejected starting relationship patches on the opening message", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValueOnce([{
      characterId: "mara", history: "", trust: 1, warmth: 0, respect: 0,
    }]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    expect(access.read().ledger.journal).toEqual([]);
    expect(access.read().activeMessages[0].memoryRejections).toContain("journal[0]: Journal id and text are required.");
    warn.mockRestore();
  });

  it("commits the opening turn without waiting for a failed relationship call", async () => {
    const access = fixture();
    access.update((current) => ({ ...current, characterFacts: [player, npc] }));
    io.inferStartingRelationships.mockRejectedValueOnce(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(runTurn({
      ...settings, session: access.read(), ...access, input: "", opening: true,
      onProse: vi.fn(), onFactsError: vi.fn(), autoCharacterPortraits: false,
    })).resolves.toBeDefined();
    expect(access.read().turnCount).toBe(1);
    expect(access.read().activeMessages.some(({ role }) => role === "gm")).toBe(true);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledWith("Starting relationship inference failed", expect.any(Error)));
    warn.mockRestore();
  });

  it("re-infers once after an opening rollback removes the prior entry", async () => {
    const access = openingAccess();
    io.inferStartingRelationships.mockResolvedValue([{ characterId: "mara", history: "Mara is Ari's sister.", trust: 1, warmth: 1, respect: 0 }]);
    const first = () => inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    await first();
    access.update((current) => ({
      ...current, startingRelationshipsDone: false, ledger: createEmptyCampaignLedger(),
      activeMessages: [{ ...openingMessage, createdAt: "regenerated" }],
    }));
    await inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    expect(io.inferStartingRelationships).toHaveBeenCalledTimes(2);
    expect(access.read().ledger.journal).toHaveLength(1);
    expect(access.read().ledger.journal[0].text).toBe("Mara is Ari's sister.");
  });

  it("restarts starting-relationship inference after editing the opening", async () => {
    const access = fixture();
    const baselineLedger = createEmptyCampaignLedger();
    const oldRelationship = {
      id: "old-starting-relationship", kind: "relationship", provenance: "world",
      text: "Mara and Ari were close sisters.", importance: 3, witnessIds: [],
      informedIds: ["mara"], tags: ["mara vale", "relationship"], locationResolution: "unknown",
      socialImpact: { targets: [{ id: "mara", warmth: 2 }] }, turnNumber: 1, active: true,
    };
    access.update((current) => ({
      ...current, turnCount: 1, startingRelationshipsDone: true,
      characterFacts: [player, npc],
      ledger: { ...baselineLedger, journal: [oldRelationship as never] },
      activeMessages: [
        { id: "player", role: "player", turnNumber: 1, rawText: "I enter", prose: "I enter", createdAt: "player" },
        { ...openingMessage, rawText: "Old opening.", prose: "Old opening.", memoryBefore: { characterFacts: [player, npc], ledger: baselineLedger } },
      ],
    }));
    io.extractLedgerUpdate.mockResolvedValueOnce({});
    io.inferStartingRelationships.mockResolvedValueOnce([{
      characterId: "mara", history: "Mara and Ari remain estranged sisters.", trust: -1, warmth: -1, respect: 0,
    }]);
    await rewriteEditedTurnMemory({
      ...settings, ...access, messageId: "opening",
      replacement: { prose: "Ari enters the inn.", rawText: "Ari enters the inn." },
    });
    await vi.waitFor(() => {
      expect(io.inferStartingRelationships).toHaveBeenCalledTimes(1);
      expect(access.read().ledger.journal).toHaveLength(1);
    });
    expect(access.read().ledger.journal[0].text).toBe("Mara and Ari remain estranged sisters.");
  });

  it("does not restore an in-flight result after the opening is regenerated", async () => {
    const access = openingAccess();
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferStartingRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    access.update((current) => ({
      ...current, startingRelationshipsDone: false, ledger: createEmptyCampaignLedger(),
      activeMessages: [{ ...openingMessage, createdAt: "replacement" }],
    }));
    finish([{ characterId: "mara", history: "Mara is Ari's sister.", trust: 1, warmth: 1, respect: 0 }]);
    await pending;
    expect(access.read().ledger.journal).toEqual([]);
  });

  it("drops a late result after turn two becomes the latest GM message", async () => {
    const access = openingAccess();
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferStartingRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = inferStartingRelationshipsInBackground({ ...settings, session: access.read(), ...access });
    finish([{ characterId: "mara", history: "Mara is Ari's sister.", trust: 1, warmth: 1, respect: 0 }]);
    access.update((current) => ({
      ...current,
      turnCount: 2,
      activeMessages: [...current.activeMessages, {
        id: "turn-two", role: "gm" as const, turnNumber: 2,
        rawText: "The inn door opens.", prose: "The inn door opens.", createdAt: "turn-two",
      }],
    }));
    const ledger = access.read().ledger;

    await pending;

    expect(access.read().ledger).toBe(ledger);
    expect(access.read().ledger.journal).toEqual([]);
    expect(access.read().startingRelationshipsDone).toBeUndefined();
  });
});

describe("arrival relationship inference", () => {
  const player = { id: "harry", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] };
  const ron = { id: "ron", name: "Ron Weasley", role: "student", knownFacts: [], ignorantOf: [] };
  const aunt = { id: "aunt", name: "Petunia Dursley", role: "aunt", knownFacts: [], ignorantOf: [] };
  const guard = { id: "guard", name: "Guard", role: "guard", knownFacts: [], ignorantOf: [] };
  const message = (
    id: string,
    turnNumber: number,
    prose: string,
    ledgerPatch?: GameSession["activeMessages"][number]["ledgerPatch"],
  ) => ({
    id, role: "gm" as const, turnNumber, rawText: prose, prose, createdAt: id,
    ...(ledgerPatch ? { ledgerPatch } : {}),
  });
  function arrivalAccess(characters: GameSession["characterFacts"] = [ron], activeMessages = [message("arrival-5", 5, "Ron Weasley arrives.")]) {
    const access = fixture();
    access.update((current) => ({
      ...current, turnCount: 9, characterFacts: [player, ...characters], activeMessages,
    }));
    return access;
  }
  const run = (access: ReturnType<typeof fixture>) => inferArrivalRelationshipsInBackground({
    ...settings, session: access.read(), ...access,
  });

  it("skips characters with an active relationship impact or prior-tie marker", async () => {
    const access = arrivalAccess([ron, { ...guard, priorTieChecked: true }, aunt]);
    access.update((current) => ({
      ...current,
      ledger: {
        ...current.ledger,
        journal: [{
          id: "existing-impact", kind: "relationship", text: "Ron and Harry have a history.", provenance: "world",
          status: "active",
          turnNumber: 4, importance: 2, tags: [], witnessIds: [], informedIds: [], actorIds: [],
          socialImpact: { targets: [{ id: "ron", warmth: 1 }] },
        } as never],
      },
    }));
    io.inferArrivalRelationships.mockResolvedValueOnce([]);
    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledOnce();
    expect(io.inferArrivalRelationships.mock.calls[0][0].characters.map(({ id }: { id: string }) => id)).toEqual(["aunt"]);
  });

  it("keeps a character with only an ordinary dialogue impact eligible for arrival inference", async () => {
    const access = arrivalAccess([ron]);
    access.update((current) => ({
      ...current,
      ledger: {
        ...current.ledger,
        journal: [{
          id: "dialogue-impact", kind: "dialogue", text: "Ron greets Harry warmly.", provenance: "observed",
          status: "active",
          turnNumber: 4, importance: 2, tags: [], witnessIds: [], informedIds: [], actorIds: [],
          socialImpact: { targets: [{ id: "ron", warmth: 0.5 }] },
        } as never],
      },
    }));
    io.inferArrivalRelationships.mockResolvedValueOnce([]);
    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledOnce();
    expect(io.inferArrivalRelationships.mock.calls[0][0].characters.map(({ id }: { id: string }) => id)).toEqual(["ron"]);
  });

  it("continues to block arrival inference when a relationship impact is superseded", async () => {
    const access = arrivalAccess([ron]);
    access.update((current) => ({
      ...current,
      ledger: {
        ...current.ledger,
        journal: [{
          id: "superseded-relationship", kind: "relationship", text: "Ron and Harry were close.", provenance: "world",
          status: "superseded",
          turnNumber: 4, importance: 2, tags: [], witnessIds: [], informedIds: [], actorIds: [],
          socialImpact: { targets: [{ id: "ron", warmth: 1 }] },
        } as never],
      },
    }));
    await run(access);
    expect(io.inferArrivalRelationships).not.toHaveBeenCalled();
  });

  it("applies a tie and marks every considered character, including an omitted stranger", async () => {
    const access = arrivalAccess([ron, guard], [message("arrival-5", 5, "Ron and the Guard enter.")]);
    io.inferArrivalRelationships.mockResolvedValueOnce([{
      characterId: "ron", history: "Harry and Ron were best friends at Hogwarts.", trust: 3, warmth: 1, respect: 0,
    }]);
    await run(access);
    expect(access.read().characterFacts.find(({ id }) => id === "ron")?.priorTieChecked).toBe(true);
    expect(access.read().characterFacts.find(({ id }) => id === "guard")?.priorTieChecked).toBe(true);
    expect(access.read().ledger.journal[0]).toMatchObject({
      id: "prior-tie-ron", kind: "relationship", provenance: "world",
      informedIds: ["ron"], tags: ["ron weasley", "relationship"], turnNumber: 5,
      socialImpact: { targets: [{ id: "ron", trust: 4, warmth: 2 }] },
    });
    expect(access.read().activeMessages[0].ledgerPatch?.journal?.[0]).toMatchObject({ id: "prior-tie-ron" });
  });

  it("anchors named characters at their first mention and unnamed characters at the story opening", async () => {
    const access = arrivalAccess(
      [ron, aunt, { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] }],
      [
        message("opening", 1, "The Hogwarts doors open."),
        message("first", 5, "Ron arrives."),
        message("second", 9, "Petunia Dursley arrives."),
      ],
    );
    let finish!: (items: never[]) => void;
    io.inferArrivalRelationships
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const pending = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(1));
    expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(1);
    expect(io.inferArrivalRelationships.mock.calls[0][0].anchorMessage.id).toBe("first");
    expect(io.inferArrivalRelationships.mock.calls[0][0].characters.map(({ id }: { id: string }) => id)).toEqual(["ron"]);
    expect(io.inferArrivalRelationships.mock.calls[0][0].unseenCharacterIds).toEqual(new Set());
    finish([]);
    await pending;
    expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(3);
    expect(io.inferArrivalRelationships.mock.calls[1][0].anchorMessage.id).toBe("second");
    expect(io.inferArrivalRelationships.mock.calls[1][0].characters.map(({ id }: { id: string }) => id)).toEqual(["aunt"]);
    expect(io.inferArrivalRelationships.mock.calls[1][0].unseenCharacterIds).toEqual(new Set());
    expect(io.inferArrivalRelationships.mock.calls[2][0].anchorMessage.id).toBe("opening");
    expect(io.inferArrivalRelationships.mock.calls[2][0].characters.map(({ id }: { id: string }) => id)).toEqual(["mara"]);
    expect(io.inferArrivalRelationships.mock.calls[2][0].unseenCharacterIds).toEqual(new Set(["mara"]));
  });

  it("anchors a character to its first ledger patch before a common-noun opening match", async () => {
    const chandler = { id: "chandler", name: "Chandler", role: "merchant", knownFacts: [], ignorantOf: [] };
    const opening = message("opening", 1, "The chandler's lane curves behind the inn.");
    const creation = message("creation", 2, "A woman with grey hair waits by the door.", {
      characters: [{ id: "chandler", name: "Chandler" }],
    });
    expect(createCharacterMatcher([player, chandler])(opening.prose)
      .some(({ characterId }) => characterId === "chandler")).toBe(true);

    const access = arrivalAccess([chandler], [opening, creation]);
    io.inferArrivalRelationships.mockResolvedValueOnce([]);
    await run(access);

    const request = io.inferArrivalRelationships.mock.calls[0][0];
    expect(request.anchorMessage.id).toBe("creation");
    expect(request.anchorMessage.prose).toBe("A woman with grey hair waits by the door.");
    expect(request.unseenCharacterIds).toEqual(new Set());
  });

  it("deduplicates concurrent callers for the same session and anchor", async () => {
    const access = arrivalAccess();
    let finish!: (items: never[]) => void;
    io.inferArrivalRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledOnce());
    const second = run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledOnce();
    finish([]);
    await Promise.all([first, second]);
    expect(io.inferArrivalRelationships).toHaveBeenCalledOnce();
  });

  it("discards a late result when rollback removes its anchor", async () => {
    const access = arrivalAccess();
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferArrivalRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledOnce());
    access.update((current) => ({ ...current, activeMessages: [] }));
    finish([{ characterId: "ron", history: "Harry and Ron were friends.", trust: 1, warmth: 1, respect: 0 }]);
    await pending;
    expect(access.read().characterFacts[1].priorTieChecked).toBeUndefined();
    expect(access.read().ledger.journal).toEqual([]);
  });

  it.each(["edited", "regenerated"] as const)("drops a late result when the opening is %s and leaves it retryable", async (change) => {
    const access = arrivalAccess([guard], [
      message("opening", 1, "The road stretches ahead."),
      message("later", 5, "Rain gathers over the hills."),
    ]);
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferArrivalRelationships
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([]);
    const pending = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledOnce());
    expect(io.inferArrivalRelationships.mock.calls[0][0].anchorMessage.id).toBe("opening");
    access.update((current) => {
      const activeMessages = [...current.activeMessages];
      const opening = activeMessages[0];
      activeMessages[0] = change === "edited"
        ? { ...opening, rawText: "The road ends here.", prose: "The road ends here." }
        : { ...opening, id: "opening-regenerated", createdAt: "opening-regenerated", rawText: "A new road appears.", prose: "A new road appears." };
      return { ...current, activeMessages };
    });
    finish([{ characterId: "guard", history: "The Guard once served Harry.", trust: 1, warmth: 0, respect: 0 }]);
    await pending;
    expect(access.read().characterFacts.find(({ id }) => id === "guard")?.priorTieChecked).toBeUndefined();
    expect(access.read().ledger.journal).toEqual([]);

    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(2);
    expect(io.inferArrivalRelationships.mock.calls[1][0].anchorMessage.id)
      .toBe(change === "edited" ? "opening" : "opening-regenerated");
    expect(access.read().characterFacts.find(({ id }) => id === "guard")?.priorTieChecked).toBe(true);
  });

  it("drops a late result when its creating message is regenerated and leaves it retryable", async () => {
    const chandler = { id: "chandler", name: "Chandler", role: "merchant", knownFacts: [], ignorantOf: [] };
    const opening = message("opening", 1, "The chandler's lane curves behind the inn.");
    const creation = message("creation", 5, "A woman with grey hair waits by the door.", {
      characters: [{ id: "chandler", name: "Chandler" }],
    });
    const access = arrivalAccess([chandler], [opening, creation]);
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferArrivalRelationships
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce([]);

    const pending = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledOnce());
    expect(io.inferArrivalRelationships.mock.calls[0][0].anchorMessage.id).toBe("creation");
    access.update((current) => ({
      ...current,
      activeMessages: current.activeMessages.map((entry) => entry.id === "creation" ? {
        ...entry, createdAt: "creation-regenerated", rawText: "A woman with grey hair stands by the gate.",
        prose: "A woman with grey hair stands by the gate.",
      } : entry),
    }));
    finish([{ characterId: "chandler", history: "Chandler once served Harry.", trust: 1, warmth: 0, respect: 0 }]);
    await pending;
    expect(access.read().characterFacts.find(({ id }) => id === "chandler")?.priorTieChecked).toBeUndefined();
    expect(access.read().ledger.journal).toEqual([]);

    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(2);
    expect(io.inferArrivalRelationships.mock.calls[1][0].anchorMessage.id).toBe("creation");
    expect(access.read().characterFacts.find(({ id }) => id === "chandler")?.priorTieChecked).toBe(true);
  });

  it("drops a character that acquires an active relationship entry while inference is pending", async () => {
    const access = arrivalAccess([ron, guard], [message("arrival-5", 5, "Ron and the Guard enter.")]);
    let finish!: (items: { characterId: string; history: string; trust: number; warmth: number; respect: number }[]) => void;
    io.inferArrivalRelationships.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const pending = run(access);
    await vi.waitFor(() => expect(io.inferArrivalRelationships).toHaveBeenCalledOnce());
    access.update((current) => ({
      ...current,
      ledger: {
        ...current.ledger,
        journal: [{
          id: "new-impact", kind: "relationship", text: "Ron and Harry were close.", provenance: "world",
          status: "active",
          turnNumber: 5, importance: 2, tags: [], witnessIds: [], informedIds: [], actorIds: [],
          socialImpact: { targets: [{ id: "ron", warmth: 1 }] },
        } as never],
      },
    }));
    finish([
      { characterId: "ron", history: "Harry and Ron were friends.", trust: 1, warmth: 1, respect: 0 },
      { characterId: "guard", history: "The Guard once served Harry.", trust: 1, warmth: 0, respect: 0 },
    ]);
    await pending;
    expect(access.read().ledger.journal.map(({ id }) => id)).toEqual(["new-impact", "prior-tie-guard"]);
    expect(access.read().characterFacts.find(({ id }) => id === "ron")?.priorTieChecked).toBeUndefined();
    expect(access.read().characterFacts.find(({ id }) => id === "guard")?.priorTieChecked).toBe(true);
  });

  it("leaves markers unset on failure and retries on a later commit", async () => {
    const access = arrivalAccess();
    io.inferArrivalRelationships.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await run(access);
    expect(access.read().characterFacts[1].priorTieChecked).toBeUndefined();
    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledTimes(2);
    expect(access.read().characterFacts[1].priorTieChecked).toBe(true);
    expect(warn).toHaveBeenCalledWith("Arrival relationship inference failed", expect.any(Error));
    warn.mockRestore();
  });

  it("waits while opening inference is pending", async () => {
    const access = arrivalAccess([ron], [message("opening", 1, "Ari meets Ron.")]);
    access.update((current) => ({ ...current, turnCount: 1 }));
    await run(access);
    expect(io.inferArrivalRelationships).not.toHaveBeenCalled();
    access.update((current) => ({ ...current, startingRelationshipsDone: true }));
    await run(access);
    expect(io.inferArrivalRelationships).toHaveBeenCalledOnce();
  });
});

describe("a dead player character in a conversation", () => {
  it.each([["dead", "YOU: The body lies still.\nSERAH: He is gone.", "The body lies still."], ["dead", "SERAH: He is gone.", "…"], ["bruised", "YOU: Who rang it?\nSERAH: Not me.", "I ask who rang it"]])("remembers what happened when %s, not an unheard wish", async (healthState, reply, remembered) => {
    const { read, update } = fixture();
    const person = (id: string, name: string, isPlayer: boolean) => ({ id, name, role: "local", isPlayer, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true });
    update((session) => ({
      ...session, turnCount: 1,
      characterFacts: [{ ...person("pc", "Rook", true), healthState }, person("serah", "Serah", false)],
      activeDialogue: { participantIds: ["serah"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    }));
    io.assessDialogueInterruption.mockResolvedValue(false);
    io.streamNarration.mockResolvedValue(reply);
    await runDialogueExchange({ ...settings, session: read(), read, update, input: "I ask who rang it", onProse: vi.fn() });
    const line = read().activeMessages.findLast(({ role }) => role === "player")!;
    expect(line.rawText).toBe(remembered);
    expect(line.typedInput ?? line.rawText).toBe("I ask who rang it");
  });
});

describe("changing who is in a conversation", () => {
  const talk = () => {
    const access = fixture();
    const person = (id: string, name: string, isPlayer = false) => ({ id, name, role: "local", isPlayer, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true });
    const line = (id: string, role: "player" | "gm", rawText: string) => ({ id, role, rawText, prose: rawText, turnNumber: 2, createdAt: "", dialogue: true });
    access.update((session) => ({
      ...session, turnCount: 2,
      characterFacts: [person("pc", "Rook", true), person("serah", "Serah"), person("orsin", "Orsin")],
      activeMessages: [line("m1", "player", "Keep this from Orsin."), line("m2", "gm", "Serah nods.")],
      activeDialogue: { participantIds: ["serah"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 1 },
    }));
    return access;
  };

  it("remembers what was said with the people who heard it before someone joins", async () => {
    const access = talk();
    expect(await changeDialogueParticipants({ ...access, ...settings, joining: ["orsin"], leaving: [] })).toBe(true);
    expect(io.extractLedgerUpdate.mock.calls[0][0].latestGmRaw).toContain("the player and Serah.");
    expect(access.read().activeDialogue).toMatchObject({ participantIds: ["serah", "orsin"], absences: { orsin: [{ until: "m2" }] }, exchangesSinceExtraction: 0 });
  });

  it("changes nobody when the talk so far cannot be remembered", async () => {
    const access = talk();
    io.extractLedgerUpdate.mockRejectedValue(new Error("offline"));
    expect(await changeDialogueParticipants({ ...access, ...settings, joining: ["orsin"], leaving: [] })).toBe(false);
    expect(access.read().activeDialogue?.participantIds).toEqual(["serah"]);
  });

  it("never leaves a conversation with nobody in it", async () => {
    const access = talk();
    expect(await changeDialogueParticipants({ ...access, ...settings, joining: [], leaving: ["serah"] })).toBe(false);
    expect(access.read().activeDialogue?.participantIds).toEqual(["serah"]);
  });

  it("remembers only the stretch a returning person was away for", async () => {
    const access = talk();
    const say = (id: string) => access.update((session) => ({
      ...session, activeMessages: [...session.activeMessages, { id, role: "gm", turnNumber: session.turnCount, rawText: `Line ${id}`, prose: `Line ${id}`, dialogue: true, createdAt: "" }],
    }));
    const change = (joining: string[], leaving: string[]) => changeDialogueParticipants({ ...access, ...settings, joining, leaving });
    await change(["orsin"], []);
    say("heard");
    await change([], ["orsin"]);
    say("missed");
    await change(["orsin"], []);
    const session = access.read();
    expect(session.activeDialogue?.absences).toEqual({ orsin: [{ until: "m2" }, { after: "heard", until: "missed" }] });
    const context = buildDialogueContext(session, "Hello again", session.activeDialogue!);
    expect(context).toContain('"didNotHear":"messages 1 to 2, messages 4 to 4"');
    expect(context).toContain("3. gm: Line heard");
    expect(context).toMatch(/Line heard\n\([^)]*is away[^)]*\)\n4\. gm: Line missed\n\([^)]*joins now/);
  });

  it("still knows what someone missed when a new conversation starts", async () => {
    const access = talk();
    io.summarizeConversation.mockResolvedValue("They agreed.");
    access.update((session) => ({
      ...session, storyBlocks: [{ id: "b1", kind: "talk", people: ["serah", "orsin"] }],
      activeDialogue: { ...session.activeDialogue!, blockId: "b1", participantIds: ["serah", "orsin"] },
      activeMessages: session.activeMessages.map((message) => ({ ...message, blockId: "b1" })),
    }));
    await changeDialogueParticipants({ ...access, ...settings, joining: [], leaving: ["orsin"] });
    access.update((session) => ({
      ...session, activeMessages: [...session.activeMessages, { id: "price", role: "gm", turnNumber: 2, rawText: "Ninety gold.", prose: "Ninety gold.", dialogue: true, blockId: "b1", createdAt: "" }],
    }));
    await exitDialogue({ ...access, ...settings, closingBeat: false });
    await enterDialogue({ ...access, ...settings, participantIds: ["serah"] });
    expect(access.read().activeDialogue?.absences).toEqual({ orsin: [{ after: "m2" }] });
    await changeDialogueParticipants({ ...access, ...settings, joining: ["orsin"], leaving: ["serah"] });
    await exitDialogue({ ...access, ...settings, closingBeat: false });
    await enterDialogue({ ...access, ...settings, participantIds: ["orsin"] });
    const session = access.read();
    expect(session.activeDialogue?.absences?.orsin).toEqual([{ after: "m2", until: "price" }]);
    expect(buildDialogueContext(session, "What did we agree?", session.activeDialogue!)).toContain('"didNotHear":"messages 3 to 3"');
  });

  it("counts only this conversation as missed by someone who joins it late, every time", async () => {
    io.summarizeConversation.mockResolvedValue("They talked.");
    const access = talk();
    const line = (id: string, turnNumber: number) => ({ id, role: "gm" as const, rawText: id, prose: id, turnNumber, createdAt: "", dialogue: true });
    access.update((session) => ({ ...session, activeMessages: [line("old", 1), ...session.activeMessages.map((message) => ({ ...message, blockId: "talk" }))],
      storyBlocks: [{ id: "talk", kind: "talk", people: ["serah"] }], activeDialogue: { ...session.activeDialogue!, blockId: "talk" } }));
    await changeDialogueParticipants({ ...access, ...settings, joining: ["orsin"], leaving: [] });
    expect(access.read().activeDialogue?.absences?.orsin).toEqual([{ after: "old", until: "m2" }]);
    await exitDialogue({ ...access, ...settings, closingBeat: false });
    access.update((session) => ({ ...session, turnCount: 5 }));
    await enterDialogue({ ...access, ...settings, participantIds: ["serah"] });
    access.update((session) => ({ ...session, turnCount: 6, activeMessages: [...session.activeMessages, line("new", 6)] }));
    await changeDialogueParticipants({ ...access, ...settings, joining: ["orsin"], leaving: [] });
    expect(access.read().activeDialogue?.absences?.orsin).toEqual([{ after: "old", until: "m2" }, { after: "m2", until: "new" }]);
  });

  it("keeps someone in the conversation when the roll to send them away failed", async () => {
    const access = talk();
    const shift = { joining: [], leaving: ["serah"], ends: false };
    await openConversationShift({ ...access, ...settings, shift: { ...shift, joining: ["orsin"] } });
    expect(await closeConversationShift({ ...access, ...settings, shift, roll: { outcome: "failure" } as never })).toBe(true);
    expect(access.read().activeDialogue?.participantIds).toEqual(["serah", "orsin"]);
    await closeConversationShift({ ...access, ...settings, shift, roll: { outcome: "success" } as never });
    expect(access.read().activeDialogue?.participantIds).toEqual(["orsin"]);
  });

  it("lets people leave only once the action has played, and repeats safely", async () => {
    const access = talk();
    const shift = { joining: ["orsin"], leaving: ["serah"], ends: false };
    await openConversationShift({ ...access, ...settings, shift });
    await openConversationShift({ ...access, ...settings, shift });
    expect(access.read().activeDialogue?.participantIds).toEqual(["serah", "orsin"]);
    expect(await closeConversationShift({ ...access, ...settings, shift })).toBe(true);
    expect(await closeConversationShift({ ...access, ...settings, shift })).toBe(true);
    expect(access.read().activeDialogue?.participantIds).toEqual(["orsin"]);
  });

  it("keeps the conversation open when an action ends it but its memories cannot be saved", async () => {
    const access = talk();
    io.extractLedgerUpdate.mockRejectedValue(new Error("offline"));
    expect(await openConversationShift({ ...access, ...settings, shift: { joining: [], leaving: [], ends: true } })).toMatchObject({ memoriesPreserved: false });
    expect(access.read().activeDialogue).toMatchObject({ exchangesSinceExtraction: 1 });
  });
});

describe("replies in a conversation", () => {
  it("offers ways to answer without letting them into the spoken transcript", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session, turnCount: 1,
      characterFacts: [{ id: "serah", name: "Serah", role: "local", isPlayer: false, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true }],
      activeDialogue: { participantIds: ["serah"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    }));
    io.assessDialogueInterruption.mockResolvedValue(false);
    io.streamNarration.mockImplementation(async ({ onChunk }) => {
      const reply = "YOU: Who rang it?\nSERAH: Not me.\n\n---\nPOSSIBLE VECTORS:\n1. I press her about the bell [talk]\n2. I offer her coin [danger]";
      onChunk(reply);
      return reply;
    });
    const onProse = vi.fn();
    const onMessage = vi.fn();
    io.classifyVectors.mockResolvedValueOnce(["talk", "danger"]);
    await runDialogueExchange({ ...settings, session: read(), read, update, input: "I ask who rang it", onProse, onMessage });
    const reply = read().activeMessages.at(-1);
    expect(reply).toMatchObject({
      prose: "SERAH: Not me.",
      vectors: ["I press her about the bell", "I offer her coin"],
      vectorKinds: ["talk", "danger"],
    });
    expect(reply?.rawText).not.toContain("VECTORS");
    expect(onProse.mock.lastCall?.[0]).not.toContain("VECTORS");
    expect(onMessage.mock.lastCall?.[0].id).toBe(reply?.id);
    expect(onMessage.mock.lastCall?.[1].activeMessages.at(-1)?.id).toBe(reply?.id);
  });

  it("stores participant thoughts but keeps them out of the player line, preview, and transcript", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session,
      turnCount: 1,
      characterFacts: [
        { id: "pc", name: "Harry Potter", role: "local", isPlayer: true, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true },
        { id: "mara", name: "Mara", role: "local", isPlayer: false, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true },
      ],
      activeDialogue: { participantIds: ["mara"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    }));
    io.assessDialogueInterruption.mockResolvedValue(false);
    const reply = [
      'YOU: Harry tells Mara, "I will open the door." <thought character="Harry Potter">I plan to leave her behind.</thought>',
      'MARA: I will keep watch. <thought character="Mara">I need to hide the key.</thought> She watches the door. <thought character="Unknown">I know a secret.</thought>',
    ].join("\n\n");
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(reply);
      return reply;
    });
    const stripped = stripDialogueMarkup(reply);
    expect(stripped).toContain('<thought character="Mara">I need to hide the key.</thought>');
    const split = splitVoicedIntent(stripped);
    expect(split.voicedIntent).toContain('<thought character="Harry Potter">I plan to leave her behind.</thought>');
    expect(split.rest).toContain('<thought character="Mara">I need to hide the key.</thought>');
    const onProse = vi.fn();

    await runDialogueExchange({ ...settings, session: read(), read, update, input: "I will open the door.", onProse });

    const [player, gm] = read().activeMessages.slice(-2);
    expect(player.prose.trim()).toBe('Harry tells Mara, "I will open the door."');
    expect(gm.prose.trim()).toBe("MARA: I will keep watch. She watches the door.");
    expect(gm.inlineThoughts).toEqual([{
      id: expect.any(String), characterId: "mara", text: "I need to hide the key.", offset: gm.prose.indexOf("She watches the door."),
    }]);
    for (const privateText of ["I plan to leave her behind.", "I need to hide the key.", "I know a secret."]) {
      expect(player.prose).not.toContain(privateText);
      expect(gm.prose).not.toContain(privateText);
      expect(gm.rawText).not.toContain(privateText);
      expect(onProse.mock.calls.flat().join("\n")).not.toContain(privateText);
      expect(buildDialogueContext(read(), "What next?", read().activeDialogue!)).not.toContain(privateText);
    }
  });

  it("keeps multiline thoughts with speaker-like lines intact", async () => {
    const { read, update } = fixture();
    update((session) => ({
      ...session,
      turnCount: 1,
      characterFacts: [
        { id: "pc", name: "Harry Potter", role: "local", isPlayer: true, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true },
        { id: "mara", name: "Mara", role: "local", isPlayer: false, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true },
      ],
      activeDialogue: { participantIds: ["mara"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    }));
    io.assessDialogueInterruption.mockResolvedValue(false);
    const reply = [
      "YOU: Harry tells Mara, I'll stay until sunrise.",
      "MARA: Then I will keep the lantern lit.",
      '<thought character="Mara">',
      "I should have told him about the letter.",
      "Harry: I know he already read it.",
      "</thought>",
      "MARA: She looks back toward the door.",
    ].join("\n");
    io.streamNarration.mockImplementationOnce(async ({ onChunk }) => {
      onChunk(reply);
      return reply;
    });
    const onProse = vi.fn();

    await runDialogueExchange({ ...settings, session: read(), read, update, input: "I will stay.", onProse });

    const gm = read().activeMessages.at(-1)!;
    expect(gm.prose).not.toContain("I should have told him");
    expect(gm.prose).not.toContain("Harry: I know he already read it.");
    expect(gm.inlineThoughts).toHaveLength(1);
    expect(gm.inlineThoughts?.[0]).toMatchObject({
      id: expect.any(String), characterId: "mara",
      text: "I should have told him about the letter. Harry: I know he already read it.",
    });
    expect(gm.rawText).not.toContain("I should have told him");
    expect(onProse.mock.calls.flat().join("\n")).not.toContain("Harry: I know he already read it.");
  });
});

describe("who can join a conversation", () => {
  it.each([[undefined, true], [false, false]])("treats presence %s as reachable: %s", async (presentInScene, opens) => {
    const access = fixture();
    access.update((session) => ({ ...session, characterFacts: [{ id: "orsin", name: "Orsin", role: "local", isPlayer: false, knownFacts: [], ignorantOf: [], locationId: "", presentInScene }] }));
    expect(await enterDialogue({ ...settings, ...access, participantIds: ["orsin"] })).toBe(opens);
    expect(access.read().characterFacts[0].presentInScene).toBe(opens);
  });
});

describe("the block a conversation plays out in", () => {
  const start = async () => {
    const access = fixture();
    access.update((session) => ({
      ...session, turnCount: 1,
      characterFacts: ["serah", "orsin"].map((id) => ({ id, name: id, role: "local", isPlayer: false, knownFacts: [], ignorantOf: [], locationId: "", presentInScene: true })),
    }));
    io.assessDialogueInterruption.mockResolvedValue(false);
    await enterDialogue({ ...settings, ...access, participantIds: ["serah"] });
    return access;
  };
  const talk = (access: Awaited<ReturnType<typeof start>>) => {
    io.streamNarration.mockResolvedValueOnce("SERAH: The patrols doubled.");
    return runDialogueExchange({ ...settings, ...access, session: access.read(), input: "I ask about the bell", onProse: vi.fn() });
  };

  const tube = { inventory: [{ op: "add" as const, id: "tube", name: "brass tube", quantity: 1, holder: { type: "player" as const } }] };

  it("saves an item the moment it changes hands, and only once", async () => {
    const access = await start();
    io.assessItemsChanged.mockResolvedValueOnce(true);
    io.extractLedgerUpdate.mockResolvedValueOnce(tube);
    await talk(access);
    expect(access.read().ledger.inventory).toMatchObject([{ name: "brass tube", quantity: 1 }]);
    expect(access.read().activeDialogue).toMatchObject({ exchangesSinceExtraction: 0 });
    io.extractLedgerUpdate.mockClear();
    await talk(access);
    expect(io.extractLedgerUpdate).not.toHaveBeenCalled();
    expect(access.read().ledger.inventory).toHaveLength(1);
  });

  it("leaves offers and promises alone", async () => {
    const access = await start();
    io.extractLedgerUpdate.mockClear();
    await talk(access);
    expect(io.extractLedgerUpdate).not.toHaveBeenCalled();
    expect(access.read().activeDialogue).toMatchObject({ exchangesSinceExtraction: 1 });
  });

  it("tries again after the next exchange when saving a handover failed", async () => {
    const access = await start();
    io.assessItemsChanged.mockResolvedValueOnce(true);
    io.extractLedgerUpdate.mockRejectedValueOnce(new Error("busy")).mockRejectedValueOnce(new Error("busy"));
    await talk(access);
    expect(access.read().activeDialogue).toMatchObject({ itemsUnsaved: true, exchangesSinceExtraction: 1 });
    io.extractLedgerUpdate.mockResolvedValueOnce(tube);
    await talk(access);
    expect(access.read().ledger.inventory).toMatchObject([{ name: "brass tube", quantity: 1 }]);
    expect(access.read().activeDialogue?.itemsUnsaved).toBeUndefined();
  });

  it("holds every exchange and closes with what came of it", async () => {
    const access = await start();
    await talk(access);
    await changeDialogueParticipants({ ...settings, ...access, joining: ["orsin"], leaving: [] });
    io.summarizeConversation.mockResolvedValue("The patrols have doubled.");
    io.streamNarration.mockResolvedValueOnce("The lamp gutters.");
    await exitDialogue({ ...settings, ...access });
    const { storyBlocks, activeMessages } = access.read();
    expect(storyBlocks).toEqual([{ id: expect.any(String), kind: "talk", people: ["serah", "orsin"], ended: true, absences: { orsin: [{ until: expect.any(String) }] }, summary: "The patrols have doubled." }]);
    expect(activeMessages.map(({ blockId }) => blockId)).toEqual(Array(3).fill(storyBlocks?.[0].id));
  });

  it("extracts dialogue movement so leavers, stayers, and returning characters get current presence", async () => {
    const access = await start();
    access.update((session) => ({
      ...session,
      characterFacts: [...session.characterFacts, { id: "guard", name: "Guard", role: "guard", knownFacts: [], ignorantOf: [], presentInScene: true }],
      ledger: {
        ...session.ledger, playerLocationId: "corridor",
        locations: [
          { id: "corridor", label: "Corridor", firstTurn: 1, updatedTurn: 1 },
          { id: "room", label: "Room", firstTurn: 1, updatedTurn: 1 },
        ],
      },
    }));
    await talk(access);
    io.summarizeConversation.mockResolvedValue("They enter the room together.");
    io.extractLedgerUpdate.mockResolvedValueOnce({
      playerLocationId: "room",
      characters: [
        { id: "serah", locationId: "room", presence: "present" },
        { id: "orsin", locationId: "room", presence: "present" },
        { id: "guard", locationId: "corridor", presence: "absent" },
      ],
    });
    await exitDialogue({ ...settings, ...access, closingBeat: false });
    const request = io.extractLedgerUpdate.mock.calls.at(-1)?.[0];
    expect(request?.latestGmRaw).toContain("movement");
    expect(request?.latestGmRaw).not.toContain("entirely in the current scene");
    expect(access.read().characterFacts.find(({ id }) => id === "serah")?.presentInScene).toBe(true);
    expect(access.read().characterFacts.find(({ id }) => id === "orsin")?.presentInScene).toBe(true);
    expect(access.read().characterFacts.find(({ id }) => id === "guard")?.presentInScene).toBe(false);
  });

  it("breaks off when the reply turns dangerous", async () => {
    const access = await start();
    const knife: DangerReading = { title: "Serah's knife", status: "At your throat" };
    io.assessDanger.mockResolvedValueOnce(knife);
    io.summarizeConversation.mockResolvedValue("She drew a knife.");
    expect(await talk(access)).toEqual({ interrupted: true });
    io.assessDanger.mockResolvedValueOnce(knife);
    io.streamNarration.mockResolvedValueOnce("The blade stays where it is.");
    await exitDialogue({ ...settings, ...access, interrupted: true });
    expect(access.read().activeDialogue).toBeUndefined();
    expect(access.read().activeMessages.at(-1)?.danger).toEqual(knife);
  });

  it("never closes a chapter in the middle of it", async () => {
    const access = await start();
    await talk(access);
    access.update((session) => ({ ...session, pendingCompression: { reason: "asked", suggestedTitle: "Bells" } }));
    await confirmChapter({ ...settings, ...access });
    expect(io.compressChapter).not.toHaveBeenCalled();
    expect(io.observePlayerPreference).not.toHaveBeenCalled();
    expect(access.read()).toMatchObject({ chapters: [], pendingCompression: null, activeDialogue: { participantIds: ["serah"] } });
    expect(access.read().activeMessages.length).toBeGreaterThan(0);
  });

  it("still closes when the summary cannot be written", async () => {
    const access = await start();
    await talk(access);
    io.summarizeConversation.mockRejectedValue(new Error("offline"));
    await exitDialogue({ ...settings, ...access, closingBeat: false });
    expect(access.read().activeDialogue).toBeUndefined();
    expect(access.read().storyBlocks).toEqual([{ id: expect.any(String), kind: "talk", people: ["serah"], ended: true }]);
  });

  it("keeps the pending exchanges when the final extraction throws, then saves them on retry", async () => {
    const access = await start();
    await talk(access);
    const before = access.read();
    io.summarizeConversation.mockResolvedValue("The patrols have doubled.");
    io.extractLedgerUpdate.mockRejectedValue(new Error("offline"));
    expect(await exitDialogue({ ...settings, ...access })).toEqual({ exited: false, memoriesPreserved: false });
    expect(access.read().activeDialogue).toEqual(before.activeDialogue);
    expect(access.read().activeMessages).toEqual(before.activeMessages);
    expect(access.read().storyBlocks).toEqual(before.storyBlocks);

    io.extractLedgerUpdate.mockReset().mockResolvedValue({});
    expect(await exitDialogue({ ...settings, ...access, closingBeat: false })).toEqual({ exited: true, memoriesPreserved: true });
    expect(io.extractLedgerUpdate).toHaveBeenCalledOnce();
    expect(access.read().activeDialogue).toBeUndefined();
  });

  it("still reads the danger when leaving is retried after an interrupted exit failed", async () => {
    const access = await start();
    await talk(access);
    io.summarizeConversation.mockResolvedValue("She drew a knife.");
    io.extractLedgerUpdate.mockRejectedValue(new Error("offline"));
    expect(await exitDialogue({ ...settings, ...access, interrupted: true })).toEqual({ exited: false, memoriesPreserved: false });
    expect(access.read().activeDialogue).toMatchObject({ interrupted: true });

    const knife: DangerReading = { title: "Serah's knife", status: "At your throat" };
    io.extractLedgerUpdate.mockReset().mockResolvedValue({});
    io.assessDanger.mockResolvedValueOnce(knife);
    io.streamNarration.mockResolvedValueOnce("The blade stays where it is.");
    expect(await exitDialogue({ ...settings, ...access })).toEqual({ exited: true, memoriesPreserved: true });
    expect(access.read().activeMessages.at(-1)).toMatchObject({ closingBeat: true, danger: knife });
  });

  it("leaves no block behind when nobody spoke", async () => {
    const access = await start();
    await exitDialogue({ ...settings, ...access, closingBeat: false });
    expect(access.read().storyBlocks).toEqual([]);
  });
});

describe("danger through a turn", () => {
  const wolves: DangerReading = { title: "Pack of wolves", status: "Three circling you" };
  const callbacks = { onProse: vi.fn(), onFactsError: vi.fn() };
  const turn = (access: ReturnType<typeof fixture>, input = "I raise the torch") =>
    runTurn({ ...settings, ...access, ...callbacks, session: access.read(), input, opening: false });
  const latest = (access: ReturnType<typeof fixture>) => access.read().activeMessages.at(-1);

  it("keeps the turn that starts danger, and every turn inside it, short", async () => {
    const access = fixture();
    const paced = (call: number) => io.streamNarration.mock.calls[call][0].prompt.includes("## Pace");
    await turn(access);
    expect(paced(0)).toBe(false);
    io.assessDanger.mockResolvedValueOnce(wolves);
    await runTurn({ ...settings, ...access, ...callbacks, session: access.read(), input: "I punch him", opening: false, startsDanger: true });
    expect(paced(1)).toBe(true);
    io.assessDanger.mockResolvedValueOnce({ ...wolves, status: "", ended: true, outcome: "Driven off" });
    await turn(access);
    expect(paced(2)).toBe(true);
    await turn(access);
    expect(paced(3)).toBe(false);
  });

  it("begins with one narration and tells the next one about it", async () => {
    const access = fixture();
    io.assessDanger.mockResolvedValueOnce(wolves);
    await turn(access);
    expect(latest(access)?.danger).toEqual(wolves);
    expect(io.streamNarration.mock.calls[0][0].prompt).not.toContain("Danger Under Way");

    io.assessDanger.mockResolvedValueOnce({ ...wolves, status: "", ended: true, outcome: "Driven off" });
    await turn(access);
    const { prompt } = io.streamNarration.mock.calls[1][0];
    expect(prompt).toContain("Pack of wolves");
    expect(latest(access)?.danger).toMatchObject({ ended: true, outcome: "Driven off" });
  });

  it("belongs to each version of a regenerated turn", async () => {
    const access = fixture();
    io.assessDanger.mockResolvedValueOnce(wolves);
    await turn(access);
    await regenerateTurn({ ...settings, ...access, ...callbacks, session: access.read(), messageId: latest(access)!.id });
    expect(latest(access)?.danger).toBeUndefined();
    expect(latest(access)?.variants?.map(({ danger }) => danger)).toEqual([wolves, undefined]);
    access.update((session) => switchTurnVariant({ session, messageId: latest(access)!.id, canonIndex: 0 }));
    expect(latest(access)?.danger).toEqual(wolves);
  });

  it("neither begins nor ends danger when the reading fails", async () => {
    const access = fixture();
    io.assessDanger.mockRejectedValueOnce(new Error("offline"));
    await turn(access);
    expect(latest(access)?.danger).toBeUndefined();
    io.assessDanger.mockResolvedValueOnce(wolves).mockRejectedValueOnce(new Error("offline"));
    await turn(access);
    await turn(access);
    expect(latest(access)?.danger).toEqual(wolves);
  });

  it("commits a timed-out danger reading with the prior danger", async () => {
    const access = fixture();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    io.assessDanger.mockResolvedValueOnce(wolves);
    try {
      await turn(access);
      const previousTurnCount = access.read().turnCount;
      io.assessDanger.mockRejectedValueOnce(new Error("Danger assessment timed out"));
      await expect(turn(access)).resolves.toBeDefined();
      expect(access.read().turnCount).toBe(previousTurnCount + 1);
      expect(latest(access)?.danger).toEqual(wolves);
    } finally {
      warn.mockRestore();
    }
  });

  it("follows an edit that rewrites how the turn went", async () => {
    const access = fixture();
    io.assessDanger.mockResolvedValueOnce(wolves);
    await turn(access);
    const messageId = latest(access)!.id;
    await rewriteEditedTurnMemory({ ...settings, ...access, messageId, replacement: { prose: "The woods are empty.", rawText: "The woods are empty." } });
    expect(latest(access)).toMatchObject({ prose: "The woods are empty.", danger: undefined });
  });

  it.each([{ chapterBoundary: true, isOocCompress: false }, { chapterBoundary: false, isOocCompress: true }])("never closes a chapter while the danger lasts: %j", async (decision) => {
    const access = fixture();
    io.evaluateTurnDecisions.mockResolvedValue({ sceneChanged: false, ...decision });
    io.assessDanger.mockResolvedValueOnce(wolves);
    await turn(access);
    expect(access.read().pendingCompression).toBeNull();
    await turn(access, "/end-chapter");
    expect(access.read().pendingCompression).toBeNull();
    expect(asksToEndChapter(access.read(), "(OOC: is it dark?) I back away")).toBe(false);
    access.update((session) => ({ ...session, pendingCompression: { reason: "asked", suggestedTitle: "Wolves" } }));
    await confirmChapter({ ...settings, ...access });
    expect(io.compressChapter).not.toHaveBeenCalled();
    expect(io.observePlayerPreference).not.toHaveBeenCalled();
    expect(access.read()).toMatchObject({ chapters: [], pendingCompression: null });
    await turn(access);
    expect(access.read().pendingCompression).not.toBeNull();
  });

});
