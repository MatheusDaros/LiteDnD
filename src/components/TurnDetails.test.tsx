// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { ChatMessage, GameSession, JournalEntry } from "@/lib/types";
import { TurnDetails } from "./TurnDetails";

function mockPhoneWidth(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const query = {
    get matches() { return matches; },
    addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
      if (typeof listener === "function") listeners.add(listener as () => void);
    },
    removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
      if (typeof listener === "function") listeners.delete(listener as () => void);
    },
  } as unknown as MediaQueryList;
  vi.stubGlobal("matchMedia", vi.fn(() => query));
  return (next: boolean) => {
    matches = next;
    for (const listener of listeners) listener();
  };
}

const visibleEntry = {
  id: "visible", turnNumber: 5, text: "Harry returned the map.", kind: "memory", provenance: "extraction",
  actorIds: ["harry"], witnessIds: ["harry"], informedIds: [], importance: 2, tags: [], aboutEntryIds: [],
  status: "active", supersedes: [], createdAt: "2026-12-29T00:00:00.000Z",
  socialImpact: { targets: [{ id: "mara", trust: 0.05 }] },
} as unknown as JournalEntry;
const hiddenEntry = {
  ...visibleEntry, id: "hidden", text: "Mara made a private bargain.", actorIds: ["mara"], witnessIds: [], socialImpact: { targets: [{ id: "mara", warmth: -0.3 }] },
} as JournalEntry;
const session = {
  id: "session", characterFacts: [{ id: "harry", name: "Harry Potter", isPlayer: true }, { id: "mara", name: "Malfoid" }],
  ledger: { journal: [visibleEntry, hiddenEntry], inventory: [], locations: [] },
} as unknown as GameSession;
const message = {
  id: "gm-5", role: "gm", turnNumber: 5, rawText: "Raw GM text.", prose: "The room is quiet.",
  createdAt: "2026-12-29T00:00:00.000Z",
  inlineThoughts: [{
    id: "thought", characterId: "mara", text: "The private truth.", monologue: "A deeper private truth.",
    shown: "I might trust Harry.", offset: 0,
  }],
  thoughts: [{ characterId: "mara", text: "A legacy private truth." }],
  memoryRejections: ["Unremembered clue."],
  inventoryDelta: [{ kind: "added", name: "silver key", quantity: 1, holder: { type: "player" } }],
  diceCheck: { actionSummary: "Open the gate", visibility: "secret" },
  gmTick: "A private GM note.\nOutcome & Pacing:\nA guarded success.\nNPC Knowledge Gate:\nMalfoid -> knows: The map's route.\nWorld Facts & Clocks:\nCarrow is nearby.\nScene Cut-Off Point:\nThe guard wakes.",
} as unknown as ChatMessage;

async function mount(showRaw = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const setPhone = mockPhoneWidth(false);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(createElement(TurnDetails, { tick: message.gmTick, session, message, showRaw })));
  return {
    host,
    setPhone,
    cleanup: async () => {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("shows safe thoughts, witnessed journal entries, arrow shifts, and capped summary pills in normal play", async () => {
  const view = await mount();
  try {
    expect(view.host.textContent).toContain("Malfoid's thought");
    expect(view.host.textContent).toContain("1 memory");
    expect(view.host.textContent).toContain("Hidden check");
    expect(view.host.textContent).toContain("+1");
    expect(view.host.textContent).toContain("I might trust Harry.");
    expect(view.host.textContent).toContain("Harry returned the map.");
    expect(view.host.textContent).toContain("Trust rose slightly");
    expect(view.host.textContent).not.toContain("The private truth.");
    expect(view.host.textContent).not.toContain("A deeper private truth.");
    expect(view.host.textContent).not.toContain("A legacy private truth.");
    expect(view.host.textContent).not.toContain("Mara made a private bargain.");
    expect(view.host.textContent).not.toContain("NPC Knowledge Gate");
    expect(view.host.textContent).not.toContain("A guarded success.");
    expect(view.host.textContent).not.toContain("Raw GM text.");
    expect(view.host.querySelector("dialog[aria-label='Turn details']")).toBeNull();
  } finally {
    await view.cleanup();
  }
});

it("shows full thoughts and spoiler sections only in GM Mode", async () => {
  const view = await mount(true);
  try {
    expect(view.host.textContent).toContain("The private truth.");
    expect(view.host.textContent).toContain("A deeper private truth.");
    expect(view.host.textContent).toContain("A legacy private truth.");
    expect(view.host.textContent).toContain("NPC Knowledge Gate");
    expect(view.host.textContent).toContain("World Facts & Clocks");
    expect(view.host.textContent).toContain("Outcome & Pacing");
    expect(view.host.textContent).toContain("Scene Cut-Off Point");
    expect(view.host.textContent).toContain("Other turn notes");
    expect(view.host.textContent).toContain("Mara made a private bargain.");
    expect(view.host.textContent).toContain("Warmth ▼");
  } finally {
    await view.cleanup();
  }
});

it("opens a bottom sheet for phone-width summaries and closes it from the button", async () => {
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const view = await mount();
  try {
    await act(async () => view.setPhone(true));
    const summary = view.host.querySelector("summary")!;
    await act(async () => summary.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    const dialog = view.host.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("Not remembered");
    expect(view.host.querySelector("details")?.open).toBe(false);
    expect(view.host.querySelector("details > .mt-2")).toBeNull();
    await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close turn details"]')?.click());
    expect(dialog.open).toBe(false);
    await act(async () => view.setPhone(false));
    expect(view.host.querySelector("dialog[aria-label='Turn details']")).toBeNull();
    expect(view.host.querySelector("details > .mt-2")?.textContent).toContain("Thoughts this turn");
    const desktopDetails = view.host.querySelector("details")!;
    await act(async () => desktopDetails.querySelector("summary")?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })));
    expect(desktopDetails.open).toBe(true);
    expect(view.host.querySelector("dialog[aria-label='Turn details']")).toBeNull();
  } finally {
    await view.cleanup();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
});
