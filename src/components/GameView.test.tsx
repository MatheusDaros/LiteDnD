// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import * as dialogue from "@/lib/dialogue";
import * as characterLinks from "@/lib/characterLinks";
import * as gemini from "@/lib/geminiClient";
import {
  loadActionDeckOpen,
  loadSessions,
  loadSuggestionCombineHintDismissed,
  saveActionDeckOpen,
  saveActiveSessionId,
  saveApiKey,
  saveSuggestionCombineHintDismissed,
} from "@/lib/storage";
import { createEmptyCampaignLedger, type GameSession } from "@/lib/types";
import type { DiceCheckPlan } from "@/lib/dice";
import GameView from "./GameView";
import { prepareDiceForTurn, runTurn } from "./turnPipeline";

vi.mock("./turnPipeline", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./turnPipeline")>()),
  prepareDiceForTurn: vi.fn().mockResolvedValue({ kind: "none" }),
  runTurn: vi.fn(),
}));
vi.mock("@/lib/geminiClient", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/geminiClient")>()),
  assessConversationShift: vi.fn().mockResolvedValue({ joining: [], leaving: [], ends: false }),
  bakePlayerAction: vi.fn().mockResolvedValue("Walk down the pier."),
  recallNarrationJournalMemories: vi.fn().mockResolvedValue({ memories: [] }),
  assessDiceGate: vi.fn(),
  planDiceCheck: vi.fn(),
  streamNarration: vi.fn(),
  assessDanger: vi.fn().mockResolvedValue(undefined),
  evaluateTurnDecisions: vi.fn().mockResolvedValue({ sceneChanged: false, chapterBoundary: false, isOocCompress: false }),
  extractLedgerUpdate: vi.fn().mockResolvedValue({}),
  inferArrivalRelationships: vi.fn().mockResolvedValue([]),
  inferStartingRelationships: vi.fn().mockResolvedValue([]),
  revealNpcThought: vi.fn(),
}));
vi.mock("@/lib/dialogue", { spy: true });
vi.mock("@/lib/characterLinks", { spy: true });
vi.mock("./DiceRollReveal", () => ({ DiceRollReveal: () => null }));
vi.mock("./GmChatPanel", () => ({
  GmChatPanel: ({ initialView, onClose }: { initialView?: string; onClose: () => void }) =>
    <div data-testid="gm-tools-view" data-view={initialView}><button onClick={onClose}>Close test panel</button></div>,
}));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  loadSessions: vi.fn(),
  saveSession: vi.fn().mockResolvedValue(undefined),
}));

it("does not reparse the committed transcript or rebuild its matcher for 50 streamed chunks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "performance-campaign", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 50, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: Array.from({ length: 50 }, (_, index) => {
      const prose = Array.from({ length: 4 }, (_, paragraph) =>
        `Lantern ${index + 1}.${paragraph + 1} flickers in the salt wind. The courier looks out over the dark water as footsteps echo behind her.`).join("\n\n");
      return { id: `gm-${index}`, role: "gm", prose, rawText: prose, turnNumber: index + 1, createdAt: stamp };
    }),
  };
  let push: ((prose: string) => void) | undefined;
  let finish: () => void = () => {};
  let turn: Promise<void> | undefined;
  vi.mocked(runTurn).mockImplementation(({ onProse }) => {
    push = onProse;
    return new Promise((resolve) => { finish = () => resolve(null); });
  });
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    expect(container.querySelectorAll(".narrative")).toHaveLength(50);
    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    await act(async () => { turn = automation.send("Walk down the pier."); });
    expect(push).toBeTypeOf("function");
    vi.mocked(dialogue.parseDialogue).mockClear();
    vi.mocked(characterLinks.createCharacterMatcher).mockClear();
    const started = performance.now();
    for (let chunk = 1; chunk <= 50; chunk += 1) {
      await act(async () => { push?.(`The fog gathers over the pier: ${chunk}.`); });
    }
    const elapsed = performance.now() - started;
    const calls = vi.mocked(dialogue.parseDialogue).mock.calls;
    const committed = calls.filter(([paragraph]) => paragraph.startsWith("Lantern ")).length;
    const matchers = vi.mocked(characterLinks.createCharacterMatcher).mock.calls.length;
    console.info(`50 chunks: ${committed} committed parses, ${calls.length - committed} draft parses, ${matchers} matcher calls; ${elapsed.toFixed(1)} ms`);
    expect(container.querySelector(".prose-stream")?.textContent).toBe("The fog gathers over the pier: 50.");
    expect(committed).toBe(0);
    expect(calls.length - committed).toBe(50);
    expect(matchers).toBe(0);
  } finally {
    await act(async () => { finish(); await turn; root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("emphasizes linked character names without showing the asterisks", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "emphasized-character-link", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "pansy", name: "Pansy Parkinson", knownFacts: [], ignorantOf: [] },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{
      id: "linked-name", role: "gm", rawText: "*Pansy Parkinson*’s dot", prose: "*Pansy Parkinson*’s dot",
      turnNumber: 1, createdAt: stamp,
    }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });

    const story = container.querySelector(".narrative");
    const emphasis = story?.querySelector("em");
    expect(story?.textContent).toBe("Pansy Parkinson’s dot");
    expect(story?.textContent).not.toContain("*");
    expect(emphasis?.querySelector("button")?.textContent).toBe("Pansy Parkinson");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("labels the player line, speaker, and streaming draft with the player character's name", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const { runTurn: currentRunTurn } = await import("./turnPipeline");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "player-name-labels", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "pansy", name: "Pansy Parkinson", knownFacts: [], ignorantOf: [] },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [
      {
        id: "gm-dialogue", role: "gm", rawText: "YOU: Harry tells her, \"It should hold for an hour at least.\"\n\nPANSY: I heard you.",
        prose: "YOU: Harry tells her, \"It should hold for an hour at least.\"\n\nPANSY: I heard you.",
        turnNumber: 1, createdAt: stamp, dialogue: true,
      },
      {
        id: "player-dialogue", role: "player", rawText: "Harry tells her, \"It should hold for an hour at least.\"",
        prose: "Harry tells her, \"It should hold for an hour at least.\"",
        turnNumber: 1, createdAt: stamp, dialogue: true,
      },
    ],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let push: ((prose: string) => void) | undefined;
  let finish: () => void = () => {};
  let turn: Promise<void> | undefined;
  vi.mocked(currentRunTurn).mockImplementation(({ onProse }) => {
    push = onProse;
    return new Promise((resolve) => { finish = () => resolve(null); });
  });
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });

    const playerEyebrows = Array.from(container.querySelectorAll(".player-line .eyebrow"), ({ textContent }) => textContent);
    expect(playerEyebrows).toContain("Harry Potter");
    expect(Array.from(container.querySelectorAll("span")).some((span) =>
      span.textContent === "Harry Potter" && span.className.includes("text-sky-300/80"))).toBe(true);

    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    await act(async () => { turn = automation.send("Walk down the pier."); });
    expect(push).toBeTypeOf("function");
    await act(async () => { push?.("The tide moves against the stone."); });
    expect(container.querySelector(".turn-enter .eyebrow")?.textContent).toBe("Harry Potter");
  } finally {
    await act(async () => { finish(); if (turn) await turn; root.unmount(); });
    container.remove();
    vi.mocked(currentRunTurn).mockReset();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("resolves numbered action references against normalized suggestions from older saves", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "numbered-vector-reference", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 3, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    startingRelationshipsDone: true,
    activeMessages: [{
      id: "old-gm", role: "gm", rawText: "Harry draws his wand.", prose: "Harry draws his wand.",
      vectors: ["Harry draws his wand and fires at Carrow", "Harry draws his wand", "Harry hides"],
      turnNumber: 3, createdAt: stamp,
    }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.mocked(gemini.bakePlayerAction).mockClear().mockResolvedValueOnce("Harry hides");
  vi.mocked(runTurn).mockClear().mockResolvedValueOnce(null);
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.trim() === "Show suggestions")?.click();
    });
    const actionDeck = container.querySelector('[aria-label="Possible vectors"]');
    expect(actionDeck?.textContent).toContain("Harry hides");
    expect(actionDeck?.textContent).not.toContain("fires at Carrow");

    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    await act(async () => { await automation.send("option 2"); });
    expect(gemini.bakePlayerAction).toHaveBeenCalledWith(expect.objectContaining({
      input: "option 2",
      suggestedActions: ["Harry draws his wand", "Harry hides"],
    }));
    expect(runTurn).toHaveBeenCalledWith(expect.objectContaining({ input: "Harry hides", typedInput: "option 2" }));
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.mocked(loadSessions).mockReset();
    vi.unstubAllGlobals();
  }
});

it("waits for opening extraction before inferring relationships from the cast", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const pipeline = await vi.importActual<typeof import("./turnPipeline")>("./turnPipeline");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "opening-extraction-race", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 0, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    characterFacts: [
      { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "preset", name: "Mara", knownFacts: [], ignorantOf: [] },
    ],
    activeMessages: [],
  };
  let finishExtraction!: (patch: Awaited<ReturnType<typeof gemini.extractLedgerUpdate>>) => void;
  const extraction = new Promise<Awaited<ReturnType<typeof gemini.extractLedgerUpdate>>>((resolve) => { finishExtraction = resolve; });
  let turn: ReturnType<typeof pipeline.runTurn> | undefined;
  vi.mocked(runTurn).mockImplementation((options) => {
    turn = pipeline.runTurn(options);
    return turn;
  });
  vi.mocked(gemini.extractLedgerUpdate).mockReturnValueOnce(extraction);
  vi.mocked(gemini.inferStartingRelationships).mockClear().mockResolvedValue([]);
  vi.mocked(gemini.streamNarration).mockResolvedValueOnce("The tide moves against the stone.");

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.includes("Begin Story"))?.click();
    });

    const automation = (window as unknown as {
      litednd: { readState: (id?: string) => GameSession | null };
    }).litednd;
    await vi.waitFor(() => expect(automation.readState(session.id)?.activeMessages.some(({ role }) => role === "gm")).toBe(true));
    expect(gemini.inferStartingRelationships).not.toHaveBeenCalled();

    finishExtraction({ characters: [{ id: "introduced", name: "Nell" }] });
    await act(async () => { await turn; });
    expect(gemini.inferStartingRelationships).toHaveBeenCalledOnce();
    expect(vi.mocked(gemini.inferStartingRelationships).mock.calls[0][0].session.characterFacts.map(({ id }) => id))
      .toEqual(["pc", "preset", "introduced"]);
  } finally {
    finishExtraction({});
    await act(async () => { if (turn) await turn; root.unmount(); });
    container.remove();
    vi.mocked(runTurn).mockReset();
    vi.mocked(gemini.extractLedgerUpdate).mockResolvedValue({});
    vi.mocked(gemini.inferStartingRelationships).mockReset().mockResolvedValue([]);
    vi.unstubAllGlobals();
  }
});

it("backfills arrival relationships once on load and groups characters by anchor", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "arrival-load-backfill", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 9, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    startingRelationshipsDone: true,
    characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "ron", name: "Ron Weasley", knownFacts: [], ignorantOf: [] },
      { id: "petunia", name: "Petunia Dursley", knownFacts: [], ignorantOf: [] },
      { id: "mara", name: "Mara Vale", knownFacts: [], ignorantOf: [] },
    ],
    activeMessages: [
      { id: "first", role: "gm", rawText: "Ron arrives.", prose: "Ron arrives.", turnNumber: 5, createdAt: "first" },
      { id: "last", role: "gm", rawText: "Petunia arrives.", prose: "Petunia arrives.", turnNumber: 9, createdAt: "last" },
    ],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.mocked(gemini.inferArrivalRelationships).mockReset().mockResolvedValue([]);
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    await vi.waitFor(() => expect(gemini.inferArrivalRelationships).toHaveBeenCalledTimes(2));
    expect(vi.mocked(gemini.inferArrivalRelationships).mock.calls.map(([request]) => [
      request.anchorMessage.id, request.characters.map(({ id }) => id),
    ])).toEqual([["first", ["ron", "mara"]], ["last", ["petunia"]]]);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.mocked(gemini.inferArrivalRelationships).mockReset().mockResolvedValue([]);
    vi.unstubAllGlobals();
  }
});

it("starts recall before dice preparation resolves, binds the roll, and handles rejected unused recall", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const pipeline = await vi.importActual<typeof import("./turnPipeline")>("./turnPipeline");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "parallel-recall", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "normal",
    chapters: [], characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{ id: "opening", role: "gm", rawText: "The pier is slick.", prose: "The pier is slick.", turnNumber: 1, createdAt: stamp }],
  };
  const brief = { publicSummary: "Cross the pier", narrationDetails: "Show the slippery boards" };
  const plan: DiceCheckPlan = {
    id: "cross-pier", campaignId: session.id, turnNumber: 2, playerInput: "Walk down the pier.",
    actionSummary: "Cross the pier", canonicalIntent: "Cross the slippery boards", checkType: "skill",
    components: [{ label: "Balance", ability: "dex", difficultyClass: 13, situationalModifier: 0, advantage: "normal" }],
    visibility: "public", reason: "The pier is slick",
    outcomes: { criticalSuccess: brief, success: brief, mixed: brief, failure: brief, criticalFailure: brief }, createdAt: stamp,
  };
  const gate = Promise.withResolvers<Awaited<ReturnType<typeof gemini.assessDiceGate>>>();
  const planning = Promise.withResolvers<DiceCheckPlan>();
  const rejectedRecall = Promise.withResolvers<Awaited<ReturnType<typeof gemini.recallNarrationJournalMemories>>>();
  const pendingRecall = Promise.withResolvers<Awaited<ReturnType<typeof gemini.recallNarrationJournalMemories>>>();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.mocked(prepareDiceForTurn).mockImplementation(pipeline.prepareDiceForTurn);
  vi.mocked(runTurn).mockImplementation(pipeline.runTurn);
  vi.mocked(gemini.recallNarrationJournalMemories).mockClear();
  vi.mocked(gemini.assessDiceGate).mockReturnValueOnce(gate.promise);
  vi.mocked(gemini.planDiceCheck).mockReturnValueOnce(planning.promise);
  vi.mocked(gemini.streamNarration).mockResolvedValue("You make it down the pier.");
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    let turn: Promise<void> | undefined;
    await act(async () => { turn = automation.send("Cross the pier"); });
    expect(gemini.recallNarrationJournalMemories).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ playerInput: "Walk down the pier." }));
    expect(gemini.assessDiceGate).toHaveBeenCalledTimes(1);
    expect(gemini.streamNarration).not.toHaveBeenCalled();
    const rollGate = { requiresCheck: true, secret: false, savingThrow: false, passive: true };
    await act(async () => { gate.resolve(rollGate); });
    expect(gemini.planDiceCheck).toHaveBeenCalledTimes(1);
    expect(gemini.streamNarration).not.toHaveBeenCalled();
    await act(async () => { planning.resolve(plan); await turn; });
    expect(gemini.recallNarrationJournalMemories).toHaveBeenCalledTimes(1);
    expect(gemini.streamNarration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      prompt: expect.stringMatching(/Committed Dice Result[\s\S]*Cross the slippery boards/),
    }));

    // Exercise GameView with a genuinely rejected unused promise, even if fallback itself fails.
    const start = await import("./turnPipeline");
    const recall = vi.spyOn(start, "startNarrationRecall").mockReturnValueOnce(rejectedRecall.promise);
    vi.mocked(gemini.assessDiceGate).mockResolvedValueOnce({ ...rollGate, passive: false });
    vi.mocked(gemini.planDiceCheck).mockResolvedValueOnce({ ...plan, turnNumber: 3 });
    vi.mocked(gemini.streamNarration).mockClear();
    try {
      await act(async () => { await automation.send("Cross the pier again"); });
      expect(recall).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[aria-label="Dice check"]')).not.toBeNull();
      await act(async () => { rejectedRecall.reject(new Error("Unused recall failed")); });
      expect(gemini.streamNarration).not.toHaveBeenCalled();
      await act(async () => {
        Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Dice check"] button'))
          .find((button) => button.textContent === "Cancel")?.click();
      });
      expect(container.querySelector('[aria-label="Dice check"]')).toBeNull();
    } finally {
      recall.mockRestore();
    }

    vi.mocked(gemini.recallNarrationJournalMemories).mockClear().mockReturnValueOnce(pendingRecall.promise);
    vi.mocked(gemini.assessDiceGate).mockClear();
    vi.mocked(gemini.planDiceCheck).mockClear();
    await act(async () => { await automation.send("Cross the pier again"); });
    expect(gemini.assessDiceGate).not.toHaveBeenCalled();
    expect(gemini.planDiceCheck).not.toHaveBeenCalled();
    const rollButton = Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Dice check"] button'))
      .find((button) => button.textContent?.includes("Roll the dice"));
    expect(rollButton).toBeDefined();
    await act(async () => { rollButton?.click(); });
    expect(gemini.recallNarrationJournalMemories).toHaveBeenCalledTimes(1);
    expect(gemini.streamNarration).not.toHaveBeenCalled();
    await act(async () => { pendingRecall.resolve({ memories: [] }); });
    expect(gemini.recallNarrationJournalMemories).toHaveBeenCalledTimes(1);
    expect(gemini.streamNarration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      prompt: expect.stringMatching(/Committed Dice Result[\s\S]*Cross the slippery boards/),
    }));
    vi.mocked(gemini.recallNarrationJournalMemories).mockClear();
    vi.mocked(gemini.assessDiceGate).mockResolvedValueOnce({ ...rollGate, passive: false });
    vi.mocked(gemini.planDiceCheck).mockResolvedValueOnce({ ...plan, id: "changed", turnNumber: 4, playerInput: "Climb off the pier." });
    await act(async () => { await automation.send("Try another way"); });
    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Dice check"] button'))
        .find((button) => button.textContent?.includes("Roll the dice"))?.click();
    });
    expect(vi.mocked(gemini.recallNarrationJournalMemories).mock.calls.map(([request]) => request.playerInput))
      .toEqual(["Walk down the pier.", "Climb off the pier."]);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("opens the character sheet and inventory directly from the phone actions menu", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "phone-access", title: "Harbor", createdAt: stamp, updatedAt: stamp, worldPrompt: "Harbor", characterPrompt: "Courier",
    difficulty: "sandbox", chapters: [], activeMessages: [], characterFacts: [], ledger: createEmptyCampaignLedger(),
    visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null, turnCount: 0,
    recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    saveActiveSessionId(session.id);
    vi.mocked(loadSessions).mockResolvedValue([session]);
    await act(async () => root.render(createElement(GameView)));
    const menu = container.querySelector("details") as HTMLDetailsElement;
    menu.open = true;
    const tools = Array.from(menu.querySelectorAll("button")).find(({ textContent }) => textContent?.trim().startsWith("GM Tools"));
    await act(async () => { tools?.click(); });
    expect(container.querySelector('[data-testid="gm-tools-view"]')?.getAttribute("data-view")).toBe("chat");
    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="gm-tools-view"] button')?.click(); });

    menu.open = true;
    const sheet = Array.from(menu.querySelectorAll("button")).find(({ textContent }) => textContent?.includes("Character sheet"));
    await act(async () => { sheet?.click(); });
    expect(container.querySelector('[data-testid="gm-tools-view"]')?.getAttribute("data-view")).toBe("character");

    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="gm-tools-view"] button')?.click(); });
    menu.open = true;
    const inventory = Array.from(menu.querySelectorAll("button")).find(({ textContent }) => textContent?.trim() === "Inventory");
    await act(async () => { inventory?.click(); });
    expect(container.querySelector('[aria-labelledby="ledger-inventory-title"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.mocked(loadSessions).mockReset();
    vi.unstubAllGlobals();
  }
});

it("closes an unchanged turn edit without rebuilding memory or changing monologues", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const stamp = "2026-12-01T00:00:00Z";
  const monologue = "She hopes Ari will leave.";
  const session: GameSession = {
    id: "unchanged-turn-edit", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    startingRelationshipsDone: true,
    activeMessages: [{
      id: "gm-edit", role: "gm", rawText: "Mara waits.", prose: "Mara waits.", gmTick: "Mara waits for an answer.",
      vectors: ["She asks for help.", "She hides the letter."],
      inlineThoughts: [{ id: "seed", characterId: "mara", text: "I should wait.", offset: 5, monologue }],
      turnNumber: 1, createdAt: stamp,
    }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const setTextarea = (textarea: HTMLTextAreaElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
    setter?.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  };
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => root.render(createElement(GameView)));
    const automation = (window as unknown as { litednd: { readState: (id?: string) => GameSession | null } }).litednd;
    await vi.waitFor(() => expect(automation.readState(session.id)).not.toBeNull());
    const menu = container.querySelector("details") as HTMLDetailsElement;
    menu.open = true;
    const gmMode = Array.from(menu.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.trim() === "GM Mode");
    await act(async () => gmMode?.click());
    const edit = Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.includes("Edit turn"));
    await act(async () => edit?.click());

    const dialog = container.querySelector('dialog[aria-labelledby="edit-turn-title"]') as HTMLDialogElement;
    const fields = Array.from(dialog.querySelectorAll<HTMLTextAreaElement>("textarea"));
    expect(fields).toHaveLength(3);
    await act(async () => {
      setTextarea(fields[0]!, "  Mara waits. \n");
      setTextarea(fields[1]!, "  Mara waits for an answer.   ");
      setTextarea(fields[2]!, "  She asks for help.  \n\n She hides the letter. \n");
    });
    const before = automation.readState(session.id);
    expect(before).not.toBeNull();
    vi.mocked(gemini.assessDanger).mockClear();
    vi.mocked(gemini.extractLedgerUpdate).mockClear();
    const save = Array.from(dialog.querySelectorAll<HTMLButtonElement>("button"))
      .find((button) => button.textContent?.trim() === "Save changes");
    await act(async () => save?.click());
    await vi.waitFor(() => expect(container.querySelector('dialog[aria-labelledby="edit-turn-title"]')).toBeNull());
    const after = automation.readState(session.id);
    expect(after).toEqual(before);
    expect(after?.activeMessages[0].inlineThoughts).toEqual([{ id: "seed", characterId: "mara", text: "I should wait.", offset: 5, monologue }]);
    expect(gemini.assessDanger).not.toHaveBeenCalled();
    expect(gemini.extractLedgerUpdate).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.mocked(loadSessions).mockReset();
    vi.mocked(gemini.assessDanger).mockReset().mockResolvedValue(undefined);
    vi.mocked(gemini.extractLedgerUpdate).mockReset().mockResolvedValue({});
    vi.unstubAllGlobals();
  }
});

it("resets a revealed thought when switching to a different narration variant", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const { revealNpcThought } = await import("@/lib/geminiClient");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const characterFacts = [
    { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] },
    { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [] },
  ];
  const ledger = createEmptyCampaignLedger();
  const firstThought = { id: "first-thought", characterId: "mara", text: "I should stay.", offset: 0 };
  const nextThought = { id: "next-thought", characterId: "mara", text: "I should leave.", offset: 0 };
  const session: GameSession = {
    id: "thought-variant-state", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts, ledger, visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 2, startingRelationshipsDone: true,
    recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{
      id: "thought-turn", role: "gm", turnNumber: 2, rawText: "Mara waits.", prose: "Mara waits.", createdAt: stamp,
      inlineThoughts: [firstThought], memoryBefore: { characterFacts, ledger },
      variants: [
        { rawText: "Mara waits.", prose: "Mara waits.", createdAt: stamp, inlineThoughts: [firstThought] },
        { rawText: "Mara watches.", prose: "Mara watches.", createdAt: stamp, inlineThoughts: [nextThought] },
      ],
      canonIndex: 0,
    }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.mocked(revealNpcThought).mockReset();
  vi.mocked(revealNpcThought).mockResolvedValueOnce("I trust him.").mockResolvedValueOnce("He is hiding something.");
  const thoughtButton = () => container.querySelector<HTMLButtonElement>('[aria-label="Show Mara\'s thought"]');
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });

    await act(async () => { thoughtButton()?.click(); });
    expect(container.textContent).toContain("I trust him.");

    await act(async () => {
      container.querySelector<HTMLElement>('summary[aria-label="More game actions"]')?.click();
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.trim() === "GM Mode")?.click();
    });
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Next narration variant"]')?.click(); });
    expect(container.textContent).toContain("Mara watches.");

    await act(async () => { container.querySelector<HTMLButtonElement>('[title="Turn off GM Mode"]')?.click(); });
    expect(container.textContent).not.toContain("I trust him.");
    await act(async () => { thoughtButton()?.click(); });
    await vi.waitFor(() => expect(revealNpcThought).toHaveBeenCalledTimes(2));
    expect(revealNpcThought).toHaveBeenNthCalledWith(2, expect.objectContaining({
      thought: expect.objectContaining({ id: "next-thought" }),
    }));
    expect(container.textContent).toContain("He is hiding something.");
    expect(container.textContent).not.toContain("I trust him.");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.mocked(revealNpcThought).mockReset();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("shows only lore-safe thoughts in player mode and the seed plus player version in GM Mode", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "inline-thought-ui", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeDialogue: { participantIds: ["mara"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    characterFacts: [
      { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "mara", name: "Mara", knownFacts: [], ignorantOf: [] },
    ],
    activeMessages: [{
      id: "thought-turn", role: "gm", turnNumber: 1, rawText: "Mara smiles.",
      prose: "Mara smiles.", createdAt: stamp, dialogue: true, blockId: "talk",
      inlineThoughts: [{
        id: "seed", characterId: "mara", text: "I cannot let her see this.", offset: 4,
        monologue: "I will hide the key before dawn.", shown: "I don't trust him.",
      }],
    }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });
    expect(container.textContent).not.toContain("I cannot let her see this.");
    expect(container.textContent).not.toContain("I will hide the key before dawn.");
    const playerMarker = container.querySelector<HTMLButtonElement>('[aria-label="Show Mara\'s thought"]');
    expect(playerMarker).not.toBeNull();
    await act(async () => { playerMarker?.click(); });
    expect(container.textContent).toContain("Mara feels");
    expect(container.textContent).toContain("I don't trust him.");
    expect(container.textContent).not.toContain("I cannot let her see this.");
    expect(container.textContent).not.toContain("I will hide the key before dawn.");
    await act(async () => { playerMarker?.click(); });
    await act(async () => {
      container.querySelector<HTMLElement>('summary[aria-label="More game actions"]')?.click();
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.includes("GM Mode"))?.click();
    });
    const marker = container.querySelector<HTMLButtonElement>('[aria-label="Show Mara\'s thought"]');
    expect(marker).not.toBeNull();
    await act(async () => { marker?.click(); });
    expect(container.textContent).toContain("I cannot let her see this.");
    expect(container.textContent).toContain("Player sees: I don't trust him.");
    expect(container.textContent).toContain("Mara thinks");
    await act(async () => { container.querySelector<HTMLButtonElement>('[title="Turn off GM Mode"]')?.click(); });
    expect(container.textContent).not.toContain("I cannot let her see this.");
    expect(container.textContent).not.toContain("I will hide the key before dawn.");
    expect(container.querySelector('[aria-label="Show Mara\'s thought"]')).not.toBeNull();
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    saveApiKey(previousApiKey);
    saveActiveSessionId(previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("keeps a conversation and says so when leaving or ending it cannot save its memories", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "stuck-talk", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [{ id: "serah", name: "Serah", knownFacts: [], ignorantOf: [], presentInScene: true }],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeDialogue: { participantIds: ["serah"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 1 },
    storyBlocks: [{ id: "talk", kind: "talk", people: ["Serah"] }],
    activeMessages: [
      { id: "opening", role: "gm", rawText: "The pier is slick.", prose: "The pier is slick.", turnNumber: 1, createdAt: stamp },
      { id: "line", role: "player", rawText: "Where is the bell?", prose: "Where is the bell?", turnNumber: 1, createdAt: stamp, dialogue: true, blockId: "talk" },
    ],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(({ textContent }) => textContent?.startsWith(label));
  const notices = () => Array.from(container.querySelectorAll('[role="status"]'), ({ textContent }) => textContent).join(" ");
  vi.mocked(gemini.extractLedgerUpdate).mockRejectedValue(new Error("offline"));
  vi.mocked(gemini.assessConversationShift).mockResolvedValueOnce({ joining: [], leaving: [], ends: true });
  vi.mocked(runTurn).mockClear();
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; };
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });

    await act(async () => { button("Leave")?.click(); });
    const leaveDialog = container.querySelector("dialog");
    expect(leaveDialog?.textContent).toContain("Leave the conversation?");
    await act(async () => {
      Array.from(leaveDialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((candidate) => candidate.textContent?.trim() === "Keep talking")?.click();
    });
    await act(async () => { button("Leave")?.click(); });
    const confirmLeave = container.querySelector("dialog");
    await act(async () => {
      Array.from(confirmLeave?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((candidate) => candidate.textContent?.trim() === "Leave")?.click();
    });
    await vi.waitFor(() => expect(notices()).toContain("Try leaving again"), { timeout: 5000 });
    expect(button("Leave")).toBeDefined();

    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    await act(async () => { await automation.send("I walk away."); });
    const confirm = container.querySelector<HTMLButtonElement>("dialog button.button-primary");
    await act(async () => { confirm?.click(); });
    await vi.waitFor(() => expect(notices()).toContain("still in the box"), { timeout: 5000 });
    expect(container.querySelector("textarea")?.value).toBe("I walk away.");
    expect(button("Leave")).toBeDefined();
    expect(runTurn).not.toHaveBeenCalled();
  } finally {
    vi.mocked(gemini.extractLedgerUpdate).mockResolvedValue({});
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("keeps the conversation after declining leave and ends it after confirmation", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "confirm-leave-talk", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [{ id: "serah", name: "Serah", knownFacts: [], ignorantOf: [] }],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeDialogue: { participantIds: ["serah"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    storyBlocks: [{ id: "talk", kind: "talk", people: ["Serah"] }],
    activeMessages: [{ id: "line", role: "player", rawText: "Hello.", prose: "Hello.", turnNumber: 1, createdAt: stamp, dialogue: true, blockId: "talk" }],
  };
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function close(this: HTMLDialogElement) { this.open = false; };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    await act(async () => root.render(createElement(GameView)));
    const automation = (window as unknown as { litednd: { readState: (id?: string) => GameSession | null } }).litednd;
    const leave = () => Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
      .find((candidate) => candidate.textContent?.startsWith("Leave"));

    await act(async () => { leave()?.click(); });
    let dialog = container.querySelector("dialog");
    expect(dialog?.textContent).toContain("Leave the conversation?");
    await act(async () => {
      Array.from(dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((candidate) => candidate.textContent?.trim() === "Keep talking")?.click();
    });
    expect(automation.readState(session.id)?.activeDialogue).toBeDefined();

    await act(async () => { leave()?.click(); });
    dialog = container.querySelector("dialog");
    await act(async () => {
      Array.from(dialog?.querySelectorAll<HTMLButtonElement>("button") ?? [])
        .find((candidate) => candidate.textContent?.trim() === "Leave")?.click();
    });
    await vi.waitFor(() => expect(automation.readState(session.id)?.activeDialogue).toBeUndefined(), { timeout: 5000 });
  } finally {
    await act(async () => root.unmount());
    container.remove();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.mocked(loadSessions).mockReset();
    vi.unstubAllGlobals();
  }
});

it("keeps the action in the composer when a newer story refuses the retry", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const { runTurn: currentRunTurn, TurnCommitError: CurrentTurnCommitError } = await import("./turnPipeline");
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "stale-turn-retry", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{ id: "earlier", role: "gm", rawText: "The pier is quiet.", prose: "The pier is quiet.", turnNumber: 1, createdAt: stamp }],
  };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  try {
    saveApiKey("test-key");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    vi.mocked(currentRunTurn).mockRejectedValueOnce(new CurrentTurnCommitError("stale"));
    await act(async () => { root.render(createElement(GameView)); });
    const automation = (window as unknown as { litednd: { send: (value: string) => Promise<void> } }).litednd;
    await act(async () => { await automation.send("I wait."); });

    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("");
    expect(container.textContent).toContain("The story changed on another device while this turn was being written, so this action wasn't added. Check the latest story before sending it again.");
    expect(container.textContent).not.toContain("Your action is still in the box below.");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.mocked(currentRunTurn).mockReset();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("leaves an existing draft untouched when confirming a dice roll becomes stale", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const { runTurn: currentRunTurn, TurnCommitError: CurrentTurnCommitError } = await import("./turnPipeline");
  const { loadActionDraft, saveActionDraft } = await import("@/lib/storage");
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "stale-dice-draft", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [], ledger: createEmptyCampaignLedger(), visualContinuityLedger: "",
    currentSceneLabel: "", pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{ id: "earlier", role: "gm", rawText: "The pier is quiet.", prose: "The pier is quiet.", turnNumber: 1, createdAt: stamp }],
    pendingDiceCheck: {
      plan: {
        id: "dice", playerInput: "I wait.", actionSummary: "Wait at the pier.", checkType: "skill",
        components: [{ label: "wait", ability: "dex", skill: undefined, difficultyClass: 13, situationalModifier: 0, advantage: "normal" }],
        visibility: "public", reason: "risky",
        outcomes: { criticalSuccess: [], success: [], mixed: [], failure: [], criticalFailure: [] },
        createdAt: stamp,
      },
      status: "awaiting-narration",
      typedInput: "I wait.",
      roll: { componentRolls: [], outcome: "success", seed: 1, committedAt: stamp },
    } as never,
  };
  const previousDraft = loadActionDraft(session.id);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  try {
    saveApiKey("test-key");
    saveActionDraft(session.id, "Existing draft.");
    vi.mocked(loadSessions).mockResolvedValue([session]);
    saveActiveSessionId(session.id);
    vi.mocked(currentRunTurn).mockRejectedValueOnce(new CurrentTurnCommitError("stale"));
    await act(async () => { root.render(createElement(GameView)); });
    const automation = (window as unknown as { litednd: { confirmDice: () => Promise<void> } }).litednd;
    await act(async () => { await automation.confirmDice(); });

    expect(container.querySelector<HTMLTextAreaElement>("textarea")?.value).toBe("Existing draft.");
    expect(loadActionDraft(session.id)).toBe("Existing draft.");
    expect(container.textContent).toContain("The story changed on another device while this turn was being written, so this action wasn't added. Check the latest story before sending it again.");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.mocked(currentRunTurn).mockReset();
    saveActionDraft(session.id, previousDraft);
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

it("waits for a picked conversation shift before starting narration recall", async () => {
  vi.resetModules();
  const { default: GameView } = await import("./GameView");
  const currentGemini = await import("@/lib/geminiClient");
  const currentStorage = await import("@/lib/storage");
  const pipeline = await import("./turnPipeline");
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id: "picked-talk", title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "pansy", name: "Pansy Parkinson", knownFacts: [], ignorantOf: [], presentInScene: true },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{
      id: "gm-picked-talk", role: "gm", rawText: "Pansy waits near the pier.", prose: "Pansy waits near the pier.",
      vectors: ["Harry Potter asks Pansy to talk."], vectorKinds: ["talk"],
      turnNumber: 1, createdAt: stamp,
    }],
  };
  const shift = Promise.withResolvers<Awaited<ReturnType<typeof gemini.assessConversationShift>>>();
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const recall = vi.spyOn(pipeline, "startNarrationRecall").mockResolvedValue({ memories: [] });
  const openConversation = vi.spyOn(pipeline, "openConversationShift").mockResolvedValue({ memoriesPreserved: true });
  try {
    saveApiKey("test-key");
    vi.mocked(currentStorage.loadSessions).mockResolvedValue([session]);
    vi.mocked(currentGemini.assessConversationShift).mockClear().mockReturnValueOnce(shift.promise);
    vi.mocked(currentGemini.bakePlayerAction).mockClear();
    saveActiveSessionId(session.id);
    await act(async () => { root.render(createElement(GameView)); });

    const picked = container.querySelector<HTMLButtonElement>('[data-suggestion-index="0"] button.vector');
    expect(picked).not.toBeNull();
    await act(async () => { picked?.click(); });
    await vi.waitFor(() => expect(currentGemini.bakePlayerAction).toHaveBeenCalledTimes(1));
    expect(recall).not.toHaveBeenCalled();

    await act(async () => { shift.resolve({ joining: ["pansy"], leaving: [], ends: false }); });
    await vi.waitFor(() => expect(recall).toHaveBeenCalledTimes(1));
    expect(openConversation).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    recall.mockRestore();
    openConversation.mockRestore();
    if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
    else localStorage.setItem("litednd:apiKey", previousApiKey);
    if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
    else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
    vi.unstubAllGlobals();
  }
});

function dispatchTouchPointer(target: Element, type: string) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    pointerId: { value: 17 },
    pointerType: { value: "touch" },
    button: { value: 0 },
    clientX: { value: 40 },
    clientY: { value: 40 },
  });
  target.dispatchEvent(event);
}

function stubPointerCapture() {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "setPointerCapture");
  Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });
  return () => {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, "setPointerCapture", descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  };
}

async function mountSuggestionView(id: string) {
  vi.resetModules();
  const [{ default: CurrentGameView }, storage] = await Promise.all([
    import("./GameView"),
    import("@/lib/storage"),
  ]);
  const stamp = "2026-12-01T00:00:00Z";
  const session: GameSession = {
    id, title: "At the pier", createdAt: stamp, updatedAt: stamp,
    worldPrompt: "A coastal city.", characterPrompt: "A courier.", difficulty: "sandbox",
    chapters: [], characterFacts: [
      { id: "pc", name: "Harry Potter", isPlayer: true, knownFacts: [], ignorantOf: [] },
      { id: "pansy", name: "Pansy Parkinson", knownFacts: [], ignorantOf: [] },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "",
    pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
    activeMessages: [{
      id: `${id}-gm`, role: "gm", rawText: "Pansy waits near the pier.", prose: "Pansy waits near the pier.",
      vectors: ["Harry Potter opens the gate.", "Harry Potter asks Pansy to listen."], vectorKinds: [null, "talk"],
      turnNumber: 1, createdAt: stamp,
    }],
  };
  const previousApiKey = localStorage.getItem("litednd:apiKey");
  const previousActiveSessionId = localStorage.getItem("litednd:activeSessionId");
  const previousActionsOpen = loadActionDeckOpen();
  const previousHintDismissed = loadSuggestionCombineHintDismissed();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  storage.saveApiKey("test-key");
  storage.saveActionDeckOpen(true);
  storage.saveSuggestionCombineHintDismissed(false);
  vi.mocked(storage.loadSessions).mockResolvedValue([session]);
  storage.saveActiveSessionId(session.id);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => { root.render(createElement(CurrentGameView)); });
  return {
    container,
    cleanup: async () => {
      await act(async () => { root.unmount(); });
      container.remove();
      if (previousApiKey === null) localStorage.removeItem("litednd:apiKey");
      else localStorage.setItem("litednd:apiKey", previousApiKey);
      if (previousActiveSessionId === null) localStorage.removeItem("litednd:activeSessionId");
      else localStorage.setItem("litednd:activeSessionId", previousActiveSessionId);
      saveActionDeckOpen(previousActionsOpen);
      saveSuggestionCombineHintDismissed(previousHintDismissed);
      vi.unstubAllGlobals();
    },
  };
}

it("clears touch combine state when the pointer is cancelled", async () => {
  const view = await mountSuggestionView("cancelled-suggestion-drag");
  const restorePointerCapture = stubPointerCapture();
  vi.useFakeTimers();
  try {
    const source = view.container.querySelector<HTMLElement>('[data-suggestion-index="0"] button.vector');
    expect(source).not.toBeNull();
    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { dispatchTouchPointer(source!, "pointercancel"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");

    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    expect(view.container.textContent).toContain("Tap another suggestion to combine it with 1");
    expect(view.container.querySelector("[data-suggestion-drag-preview]")).not.toBeNull();

    await act(async () => { dispatchTouchPointer(source!, "pointercancel"); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");
    expect(view.container.querySelector("[data-suggestion-drag-preview]")).toBeNull();
    expect(view.container.querySelector("[data-combine-source]")).toBeNull();

    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(source!, "lostpointercapture"); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");
  } finally {
    vi.useRealTimers();
    restorePointerCapture();
    await view.cleanup();
  }
});

it("keeps combine mode after long-press and combines the tapped target", async () => {
  const view = await mountSuggestionView("tap-combine-suggestions");
  const restorePointerCapture = stubPointerCapture();
  vi.useFakeTimers();
  try {
    const source = view.container.querySelector<HTMLElement>('[data-suggestion-index="0"] button.vector');
    const target = view.container.querySelector<HTMLButtonElement>('[data-suggestion-index="1"] button.vector');
    expect(source).not.toBeNull();
    expect(target).not.toBeNull();
    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(source!, "pointerup"); source?.click(); });
    expect(view.container.textContent).toContain("Tap another suggestion to combine it with 1");

    await act(async () => { target?.click(); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");
    expect(view.container.querySelector('[data-suggestion-index="2"]')?.textContent)
      .toContain("opens the gate, then asks Pansy to listen");
  } finally {
    vi.useRealTimers();
    restorePointerCapture();
    await view.cleanup();
  }
});

it("exits touch combine mode from its Cancel button", async () => {
  const view = await mountSuggestionView("cancel-combine-mode");
  const restorePointerCapture = stubPointerCapture();
  vi.useFakeTimers();
  try {
    const source = view.container.querySelector<HTMLElement>('[data-suggestion-index="0"] button.vector');
    expect(source).not.toBeNull();
    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(source!, "pointerup"); source?.click(); });
    expect(view.container.textContent).toContain("Tap another suggestion to combine it with 1");

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");

    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(source!, "pointerup"); source?.click(); });
    expect(view.container.textContent).toContain("Tap another suggestion to combine it with 1");

    const cancel = Array.from(view.container.querySelectorAll("button")).find((button) => button.textContent === "Cancel");
    expect(cancel).toBeDefined();
    await act(async () => { cancel?.click(); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 1");
    expect(view.container.querySelector("[data-combine-source]")).toBeNull();
  } finally {
    vi.useRealTimers();
    restorePointerCapture();
    await view.cleanup();
  }
});

it("exits combine mode when removing a combined suggestion", async () => {
  const view = await mountSuggestionView("remove-combined-suggestion");
  const restorePointerCapture = stubPointerCapture();
  vi.useFakeTimers();
  try {
    const source = view.container.querySelector<HTMLElement>('[data-suggestion-index="0"] button.vector');
    const target = view.container.querySelector<HTMLButtonElement>('[data-suggestion-index="1"] button.vector');
    expect(source).not.toBeNull();
    expect(target).not.toBeNull();

    await act(async () => { dispatchTouchPointer(source!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(source!, "pointerup"); source?.click(); });
    await act(async () => { target?.click(); });
    const combined = view.container.querySelector<HTMLElement>('[data-suggestion-index="2"] button.vector');
    expect(combined).not.toBeNull();

    await act(async () => { dispatchTouchPointer(combined!, "pointerdown"); });
    await act(async () => { vi.advanceTimersByTime(350); });
    await act(async () => { dispatchTouchPointer(combined!, "pointerup"); combined?.click(); });
    expect(view.container.textContent).toContain("Tap another suggestion to combine it with 3");

    const remove = view.container.querySelector<HTMLButtonElement>('button[aria-label="Remove combined suggestion 3"]');
    expect(remove).not.toBeNull();
    await act(async () => { remove?.click(); });
    expect(view.container.textContent).not.toContain("Tap another suggestion to combine it with 3");
    expect(view.container.querySelector('[data-suggestion-index="2"]')).toBeNull();
  } finally {
    vi.useRealTimers();
    restorePointerCapture();
    await view.cleanup();
  }
});
