// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { GameSession, JournalEntry } from "@/lib/types";
import { createEmptyCampaignLedger } from "@/lib/types";
import { importantCharacterKnowledge, sceneExcerpt, SideDrawer } from "./SideDrawer";

function memory(partial: Partial<JournalEntry> & Pick<JournalEntry, "id" | "text" | "turnNumber" | "importance">): JournalEntry {
  return {
    kind: "event", provenance: "observed", actorIds: [], witnessIds: [], informedIds: [],
    tags: [], aboutEntryIds: [], status: "active", supersedes: [], createdAt: "", ...partial,
  };
}

function session(): GameSession {
  return {
    id: "s", title: "Harbor", createdAt: "", updatedAt: "", worldPrompt: "Harbor", characterPrompt: "Courier",
    difficulty: "normal", chapters: [], activeMessages: [{ id: "gm1", role: "gm", turnNumber: 1, rawText: "", prose: "", createdAt: "" }],
    characterFacts: [
      { id: "pc", name: "Ari", isPlayer: true, knownFacts: [], ignorantOf: [], presentInScene: true },
      { id: "mara", name: "Mara", role: "innkeeper", knownFacts: ["Mara knows the ferry schedule."], ignorantOf: ["The hidden passage"], presentInScene: true },
    ],
    ledger: createEmptyCampaignLedger(), visualContinuityLedger: "", currentSceneLabel: "The harbor inn.",
    pendingCompression: null, turnCount: 1, recentSceneImageIds: [], gmChat: [], narrationTweaks: [],
  };
}

async function withDrawer(showHiddenTruth: boolean, run: (container: HTMLElement) => void, campaign = session(), initialTab: "Characters" | "World" = "Characters", focusInventory = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(createElement(SideDrawer, {
        session: campaign, onClose: () => {}, savePortrait: async () => {}, locked: false, showHiddenTruth, initialTab, focusInventory,
      }));
    });
    run(container);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    vi.unstubAllGlobals();
  }
}

it("shows the scene as plain words, without speech tags or emphasis marks", () => {
  expect(sceneExcerpt('She stops. <speech speaker="Sabine Vale" emotion="steady" tone="plain">“Pell?”</speech> *A latch* **slides**.'))
    .toBe("She stops. “Pell?” A latch slides.");
});

it("ranks relevant active character memories by importance and recency", () => {
  const campaign = session();
  const mara = campaign.characterFacts[1];
  campaign.ledger.journal = [
    memory({ id: "older", text: "Mara saw the crest.", turnNumber: 2, importance: 5, witnessIds: ["mara"] }),
    memory({ id: "newer", text: "Mara was told the bridge is watched.", turnNumber: 8, importance: 5, informedIds: ["mara"] }),
    memory({ id: "minor", text: "Mara saw a stray cat.", turnNumber: 12, importance: 2, witnessIds: ["mara"] }),
    memory({ id: "hidden", text: "Mara did not witness this.", turnNumber: 12, importance: 5 }),
    memory({ id: "superseded", text: "Old ferry schedule.", turnNumber: 12, importance: 5, witnessIds: ["mara"], supersededBy: "newer" }),
  ];
  expect(importantCharacterKnowledge(campaign, mara)).toEqual([
    { text: "Mara knows the ferry schedule.", label: "knows" },
    { text: "Mara was told the bridge is watched.", label: "was told" },
    { text: "Mara saw the crest.", label: "saw" },
    { text: "Mara saw a stray cat.", label: "saw" },
  ]);
});

it("keeps NPC knowledge behind GM Mode and limits Right now to World", async () => {
  await withDrawer(false, (container) => {
    expect(container.textContent).not.toContain("Right now");
    expect(container.textContent).not.toContain("Important to Mara");
    expect(container.querySelector('[aria-label="About Mara\'s hidden knowledge"]')).not.toBeNull();
    const world = Array.from(container.querySelectorAll("button")).find((button) => button.textContent?.includes("World"));
    expect(world).toBeDefined();
    act(() => { world!.click(); });
    expect(container.textContent).toContain("Right now");
    expect(container.textContent).not.toContain("Where things stand:");
  });
});

it("shows character knowledge and the optional scene cut-off only in their allowed states", async () => {
  const campaign = session();
  campaign.activeMessages[0]!.gmTick = "<gm_tick>\nScene Cut-Off Point: The guard is almost at the door.\n</gm_tick>";
  await withDrawer(true, (container) => {
    expect(container.textContent).toContain("Important to Mara");
    expect(container.textContent).toContain("Mara knows the ferry schedule.");
    expect(container.textContent).toContain("Doesn’t know");
    expect(container.textContent).toContain("The hidden passage");
  }, campaign);
  await withDrawer(false, (container) => {
    expect(container.textContent).not.toContain("Where things stand:");
  });
  await withDrawer(false, (container) => {
    expect(container.textContent).toContain("Where things stand:");
    expect(container.textContent).toContain("The guard is almost at the door.");
  }, campaign, "World");
});

it("opens directly to the inventory section in the World tab", async () => {
  const campaign = session();
  campaign.ledger.inventory.push({
    id: "key", name: "Iron key", quantity: 1, holder: { type: "player" }, firstTurn: 1, updatedTurn: 1,
  });
  await withDrawer(false, (container) => {
    expect(container.querySelector('[aria-labelledby="ledger-inventory-title"]')?.contains(document.activeElement)).toBe(true);
    expect(container.textContent).toContain("Iron key");
    expect(Array.from(container.querySelectorAll('nav[aria-label="Journal sections"] button'))
      .find((button) => button.textContent === "World")?.getAttribute("aria-pressed")).toBe("true");
  }, campaign, "World", true);
});
