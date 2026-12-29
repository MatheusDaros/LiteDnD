// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createEmptyCampaignLedger, type GameSession, type JournalEntry } from "@/lib/types";
import { RelationshipCard } from "./RelationshipCard";

function entry(partial: Partial<JournalEntry> & { id: string; turnNumber: number; text: string }): JournalEntry {
  return {
    kind: "event",
    provenance: "observed",
    actorIds: [],
    witnessIds: ["player", "malfoid"],
    informedIds: [],
    importance: 1,
    tags: [],
    aboutEntryIds: [],
    status: "active",
    supersedes: [],
    createdAt: new Date().toISOString(),
    ...partial,
  };
}

function sessionWith(journal: JournalEntry[]): GameSession {
  return {
    ledger: { ...createEmptyCampaignLedger(), journal },
    characterFacts: [
      { id: "player", name: "Harry", isPlayer: true },
      { id: "malfoid", name: "Malfoid", isPlayer: false },
    ],
  } as unknown as GameSession;
}

async function mountCard(session: GameSession) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(RelationshipCard, { session, npcId: "malfoid", npcName: "Malfoid" }));
  });
  return {
    host,
    async unmount() {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    },
  };
}

it("renders the signed diverging meters", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "moment", turnNumber: 1, text: "A small change", socialImpact: { targets: [{ id: "malfoid", trust: 0.5, warmth: -0.5, respectFear: 1 }] } }),
  ]));
  try {
    expect([...mounted.host.querySelectorAll('[role="img"]')].map((meter) => meter.getAttribute("aria-label"))).toEqual([
      "Trust: +½, Neutral",
      "Warmth: −½, Neutral",
      "Respect: +1, Neutral",
    ]);
  } finally {
    await mounted.unmount();
  }
});

it("shows the NPC, signed chips, and newest three moments before expanding the rest", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "oldest", turnNumber: 1, text: "Older memory text", socialImpact: { targets: [{ id: "malfoid", warmth: -0.5 }] } }),
    entry({ id: "second", turnNumber: 2, text: "Second-oldest memory", socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] } }),
    entry({ id: "third", turnNumber: 3, text: "Third memory", socialImpact: { targets: [{ id: "malfoid", respectFear: 1 }] } }),
    entry({ id: "newest", turnNumber: 4, text: "Newest memory", socialImpact: { targets: [{ id: "malfoid", trust: 0.5, warmth: -0.5 }] } }),
  ]));
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(mounted.host.textContent).toContain("Relationship with Malfoid");
    expect(mounted.host.textContent).toContain("Turn 4");
    expect(mounted.host.textContent).toContain("Trust +½");
    expect(mounted.host.textContent).toContain("Warmth −½");
    expect(mounted.host.textContent).toContain("Respect +1");
    expect(mounted.host.textContent).toContain("Show 1 more");
    expect(moments.textContent).not.toContain("Older memory text");

    const showMore = [...moments.querySelectorAll("button")].find((button) => button.textContent?.includes("Show 1 more"));
    await act(async () => showMore?.click());
    expect(moments.textContent).toContain("Older memory text");
    expect(moments.textContent).toContain("Show less");
  } finally {
    await mounted.unmount();
  }
});

it("shows the exact empty-moments state when no relationship events exist", async () => {
  const mounted = await mountCard(sessionWith([]));
  try {
    expect(mounted.host.textContent).toContain("Nothing between them has changed yet.");
  } finally {
    await mounted.unmount();
  }
});
