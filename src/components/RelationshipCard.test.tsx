// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { deriveRelationship } from "@/lib/relationships";
import { createEmptyCampaignLedger, type GameSession, type JournalEntry } from "@/lib/types";
import { buildRelationshipStanceLines, RelationshipCard, resolveRelationshipCardPrototype } from "./RelationshipCard";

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

it("only enables the query-selected prototype in development", () => {
  expect(resolveRelationshipCardPrototype("?relcard=1", true)).toBe("1");
  expect(resolveRelationshipCardPrototype("?relcard=2", true)).toBe("2");
  expect(resolveRelationshipCardPrototype("?relcard=3", true)).toBe("3");
  expect(resolveRelationshipCardPrototype("?relcard=1", false)).toBe("3");
  expect(resolveRelationshipCardPrototype("?relcard=4", true)).toBe("3");
});

it("builds the supplied stance lines from tiers and the last three moments", () => {
  const report = deriveRelationship(sessionWith([
    entry({ id: "1", turnNumber: 1, text: "A harsh beginning", socialImpact: { targets: [{ id: "malfoid", trust: -3, warmth: 3 }] } }),
    entry({ id: "2", turnNumber: 2, text: "A colder moment", socialImpact: { targets: [{ id: "malfoid", warmth: -0.5 }] } }),
    entry({ id: "3", turnNumber: 3, text: "A small repair", socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] } }),
    entry({ id: "4", turnNumber: 4, text: "Another cold moment", socialImpact: { targets: [{ id: "malfoid", warmth: -0.5 }] } }),
    entry({ id: "5", turnNumber: 5, text: "A little trust", socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] } }),
  ]), "malfoid");
  expect(buildRelationshipStanceLines(report, "Harry")).toEqual([
    "Wary of Harry, but trust is rising.",
    "Warm toward Harry, but warmth is falling.",
  ]);
  expect(buildRelationshipStanceLines(deriveRelationship(sessionWith([]), "malfoid"), "Harry"))
    .toEqual(["They don't know where they stand with Harry yet."]);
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
    expect(mounted.host.querySelector("[data-prototype=\"3\"]")).not.toBeNull();
    expect(mounted.host.textContent).toContain("Relationship with Malfoid");
    expect(mounted.host.textContent).toContain("Turn 4");
    expect(mounted.host.textContent).toContain("Trust +½");
    expect(mounted.host.textContent).toContain("Warmth −½");
    expect(mounted.host.textContent).toContain("Respect +1");
    expect(mounted.host.textContent).toContain("Show all (1)");
    expect(moments.textContent).not.toContain("Older memory text");

    const showAll = [...moments.querySelectorAll("button")].find((button) => button.textContent?.includes("Show all"));
    await act(async () => showAll?.click());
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
