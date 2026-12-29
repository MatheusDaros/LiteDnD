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

async function mountCard(session: GameSession, showHiddenTruth = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(createElement(RelationshipCard, { session, npcId: "malfoid", npcName: "Malfoid", showHiddenTruth }));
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
    const trustMeter = mounted.host.querySelector('[role="img"][aria-label="Trust: +½, Neutral"]')!;
    expect(trustMeter.querySelectorAll('[aria-hidden="true"]')).toHaveLength(6);
    const fill = trustMeter.firstElementChild as HTMLElement;
    expect(Number.parseFloat(fill.style.left)).toBeCloseTo(100 * 2.5 / 6);
    expect(Number.parseFloat(fill.style.width)).toBeCloseTo(100 / 48);
  } finally {
    await mounted.unmount();
  }
});

it.each([
  { score: 0.03, expected: "+0.03" },
  { score: 0.25, expected: "+0.25" },
  { score: 1.2, expected: "+1.2" },
  { score: 0.1 + 0.2, expected: "+0.3" },
  { score: 0.004, expected: "0" },
])("formats a relationship score of $score as $expected", async ({ score, expected }) => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "formatted", turnNumber: 1, text: "A small shift", socialImpact: { targets: [{ id: "malfoid", trust: score }] } }),
  ]));
  try {
    expect(mounted.host.querySelector('[role="img"][aria-label^="Trust:"]')?.getAttribute("aria-label"))
      .toContain(`Trust: ${expected},`);
  } finally {
    await mounted.unmount();
  }
});

it("filters tiny recent moments but keeps their deltas in the relationship score", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "tiny", turnNumber: 1, text: "A routine step", socialImpact: { targets: [{ id: "malfoid", trust: 0.03 }] } }),
    entry({ id: "threshold", turnNumber: 2, text: "A 0.05 moment", socialImpact: { targets: [{ id: "malfoid", trust: 0.05 }] } }),
  ]));
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("A 0.05 moment");
    expect(moments.textContent).not.toContain("A routine step");
    expect(mounted.host.querySelector('[role="img"][aria-label^="Trust:"]')?.getAttribute("aria-label"))
      .toContain("Trust: +0.08,");
  } finally {
    await mounted.unmount();
  }

  const allTiny = await mountCard(sessionWith([
    entry({ id: "tiny", turnNumber: 1, text: "A routine step", socialImpact: { targets: [{ id: "malfoid", trust: 0.03 }] } }),
  ]));
  try {
    const moments = allTiny.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("Nothing between them has changed yet.");
    expect(moments.textContent).not.toContain("A routine step");
  } finally {
    await allTiny.unmount();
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

it("hides unwitnessed moments outside GM Mode and includes them in GM Mode", async () => {
  const session = sessionWith([
    entry({
      id: "unwitnessed", turnNumber: 1, text: "Malfoid and the inspector make a private bargain.",
      actorIds: ["malfoid"], witnessIds: [], informedIds: [],
      socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] },
    }),
  ]);
  const playerView = await mountCard(session);
  try {
    const moments = playerView.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("Nothing between them has changed yet.");
    expect(moments.textContent).not.toContain("private bargain");
  } finally {
    await playerView.unmount();
  }

  const gmView = await mountCard(session, true);
  try {
    const moments = gmView.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("private bargain");
    expect(moments.textContent).not.toContain("Nothing between them has changed yet.");
  } finally {
    await gmView.unmount();
  }
});

it("shows a witnessed moment both outside and inside GM Mode", async () => {
  const session = sessionWith([
    entry({
      id: "witnessed", turnNumber: 1, text: "Harry watches Malfoid return the lost key.",
      actorIds: [], witnessIds: ["player", "malfoid"], informedIds: [],
      socialImpact: { targets: [{ id: "malfoid", warmth: 0.5 }] },
    }),
  ]);
  for (const showHiddenTruth of [false, true]) {
    const mounted = await mountCard(session, showHiddenTruth);
    try {
      expect(mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')?.textContent)
        .toContain("return the lost key");
    } finally {
      await mounted.unmount();
    }
  }
});

it("shows moments the player participated in or was told about outside GM Mode", async () => {
  const session = sessionWith([
    entry({
      id: "participant", turnNumber: 1, text: "Harry helped Malfoid hide the map.",
      actorIds: ["player"], witnessIds: [], informedIds: [],
      socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] },
    }),
    entry({
      id: "informed", turnNumber: 2, text: "Malfoid later told Harry about the map.",
      actorIds: ["malfoid"], witnessIds: [], informedIds: ["player"],
      socialImpact: { targets: [{ id: "malfoid", warmth: 0.5 }] },
    }),
  ]);
  const mounted = await mountCard(session);
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("helped Malfoid hide the map");
    expect(moments.textContent).toContain("told Harry about the map");
  } finally {
    await mounted.unmount();
  }
});

it("counts only visible moments when deciding whether to offer expansion", async () => {
  const session = sessionWith([
    entry({
      id: "hidden", turnNumber: 1, text: "A secret bargain.",
      actorIds: ["malfoid"], witnessIds: [], informedIds: [],
      socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] },
    }),
    ...[2, 3, 4].map((turnNumber) => entry({
      id: `visible-${turnNumber}`, turnNumber, text: `Harry witnesses moment ${turnNumber}.`,
      actorIds: [], witnessIds: ["player"], informedIds: [],
      socialImpact: { targets: [{ id: "malfoid", warmth: 0.5 }] },
    })),
  ]);
  const mounted = await mountCard(session);
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(moments.textContent).toContain("moment 4");
    expect(moments.textContent).not.toContain("A secret bargain");
    expect(moments.textContent).not.toContain("Show 1 more");
  } finally {
    await mounted.unmount();
  }
});
