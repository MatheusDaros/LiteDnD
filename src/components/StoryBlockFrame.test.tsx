// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createEmptyCampaignLedger, type GameSession, type JournalEntry, type StoryBlock } from "@/lib/types";
import { StoryBlockFrame } from "./StoryBlockFrame";

vi.mock("./useStoredImage", () => ({ useStoredImage: () => null }));

function entry(trust: number, warmth: number): JournalEntry {
  return {
    id: "relationship",
    kind: "event",
    text: "A relationship shift",
    turnNumber: 1,
    provenance: "observed",
    actorIds: [],
    witnessIds: [],
    informedIds: [],
    importance: 1,
    tags: [],
    aboutEntryIds: [],
    status: "active",
    supersedes: [],
    createdAt: new Date().toISOString(),
    socialImpact: { targets: [{ id: "npc", trust, warmth }] },
  };
}

function sessionWith(trust: number, warmth: number): GameSession {
  return {
    characterFacts: [{ id: "npc", name: "Malfoid" }],
    activeDialogue: { participantIds: ["npc"], startedAtTurn: 1, volatility: "calm", exchangesSinceExtraction: 0 },
    ledger: { ...createEmptyCampaignLedger(), journal: [entry(trust, warmth)] },
  } as unknown as GameSession;
}

async function renderMood(session: GameSession) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(StoryBlockFrame, {
      session,
      block: { id: "talk", kind: "talk", people: ["npc"] } satisfies StoryBlock,
      messages: [],
      movedOn: false,
      leaveDisabled: false,
      onOpen: vi.fn(),
      onLeave: vi.fn(),
      children: createElement("p", null, "The conversation continues."),
    }));
  });
  const mood = host.querySelector(".conversation-mood")?.textContent;
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  return mood;
}

it("hides non-negative tier 0 labels and falls back to Neutral", async () => {
  expect(await renderMood(sessionWith(1, 0.5))).toBe("Neutral");
});

it("keeps negative tier 0 trust and warmth labels", async () => {
  expect(await renderMood(sessionWith(-0.2, -0.6))).toBe("Wary · Cold");
});
