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

it("renders rank medallions, spaced tier points, tier-aware fills, and accessible meter labels", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "promotion", turnNumber: 1, text: "A tier promotion", socialImpact: { targets: [{ id: "malfoid", trust: 2 }] } }),
    entry({ id: "points", turnNumber: 2, text: "Points within the tier", socialImpact: { targets: [{ id: "malfoid", trust: 1.68, warmth: -0.6, respectFear: 0.5 }] } }),
  ]));
  try {
    expect(mounted.host.textContent).toContain("Tier 1 · Familiar");
    expect(mounted.host.textContent).toContain("Malfoid toward Harry");
    expect(mounted.host.querySelector('section[aria-label="Relationship with Malfoid"]')).not.toBeNull();
    expect(mounted.host.textContent).toContain("42 / 100");
    expect(mounted.host.textContent).toContain("Tier 0 · Cold");
    expect(mounted.host.textContent).toContain("−30 / 100");
    expect(mounted.host.textContent).toContain("Hateful at −50");
    expect(mounted.host.textContent).toContain("+25 / 100");

    const trustMeter = mounted.host.querySelector('[role="img"][aria-label="Trust: tier 1 Familiar, 42 of 100"]')!;
    const trustFill = trustMeter.firstElementChild as HTMLElement;
    expect(Number.parseFloat(trustFill.style.left)).toBe(0);
    expect(Number.parseFloat(trustFill.style.width)).toBe(42);
    expect(trustFill.className).toContain("from-[#8a6a35]");
    expect(trustMeter.parentElement?.querySelector(".sr-only")?.textContent).toBe("Tier 1 · ");
    expect(trustMeter.querySelectorAll('[aria-hidden="true"]')).toHaveLength(0);

    const warmthMeter = mounted.host.querySelector('[role="img"][aria-label="Warmth: tier 0 Cold, −30 of 100"]')!;
    const warmthFill = warmthMeter.firstElementChild as HTMLElement;
    expect(Number.parseFloat(warmthFill.style.left)).toBe(35);
    expect(Number.parseFloat(warmthFill.style.width)).toBe(15);
    expect(warmthFill.className).toContain("from-[#7f2f3a]");
    expect(warmthMeter.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
    expect((warmthMeter.querySelector('[aria-hidden="true"]') as HTMLElement).style.left).toBe("50%");

    const respectMeter = mounted.host.querySelector('[role="img"][aria-label="Respect: tier 0 Neutral, +25 of 100"]')!;
    const respectFill = respectMeter.firstElementChild as HTMLElement;
    expect(Number.parseFloat(respectFill.style.left)).toBe(50);
    expect(Number.parseFloat(respectFill.style.width)).toBe(12.5);
    expect(respectFill.className).toContain("from-[#8a6a35]");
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
      .toContain("Trust: tier 0 Stranger, +4 of 100");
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

it("shows the matching next-step caption at each tier-0 threshold and at the highest tier", async () => {
  const cases: Array<{ journal: JournalEntry[]; caption: string }> = [
    {
      journal: [entry({ id: "friendly-next", turnNumber: 1, text: "A kind word", socialImpact: { targets: [{ id: "malfoid", warmth: 0.2 }] } })],
      caption: "next: Friendly",
    },
    {
      journal: [entry({ id: "hateful-next", turnNumber: 1, text: "A slight", socialImpact: { targets: [{ id: "malfoid", warmth: -0.6 }] } })],
      caption: "Hateful at −50",
    },
    {
      journal: [entry({ id: "neutral-next", turnNumber: 1, text: "A deep hurt", socialImpact: { targets: [{ id: "malfoid", warmth: -1 }] } })],
      caption: "Neutral at 0",
    },
    {
      journal: Array.from({ length: 31 }, (_, index) => entry({
        id: `highest-${index + 1}`,
        turnNumber: index + 1,
        text: "A lasting bond",
        socialImpact: { targets: [{ id: "malfoid", warmth: 2 }] },
      })),
      caption: "Highest tier",
    },
  ];

  for (const { journal, caption } of cases) {
    const mounted = await mountCard(sessionWith(journal));
    try {
      expect(mounted.host.textContent).toContain(caption);
    } finally {
      await mounted.unmount();
    }
  }
});

it("shows moment arrow strength visually and direction/magnitude to screen readers", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "trust-slight", turnNumber: 1, text: "A routine courtesy", socialImpact: { targets: [{ id: "malfoid", trust: 0.05 }] } }),
    entry({ id: "trust-clear", turnNumber: 2, text: "A real kindness", socialImpact: { targets: [{ id: "malfoid", trust: 0.1 }] } }),
    entry({ id: "trust-sharp", turnNumber: 3, text: "A defining promise", socialImpact: { targets: [{ id: "malfoid", trust: 0.51 }] } }),
    entry({ id: "warmth-slight", turnNumber: 4, text: "A small rejection", socialImpact: { targets: [{ id: "malfoid", warmth: -0.05 }] } }),
    entry({ id: "warmth-clear", turnNumber: 5, text: "A painful rejection", socialImpact: { targets: [{ id: "malfoid", warmth: -0.1 }] } }),
    entry({ id: "warmth-sharp", turnNumber: 6, text: "A cruel betrayal", socialImpact: { targets: [{ id: "malfoid", warmth: -0.51 }] } }),
  ]));
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    const showMore = moments.querySelector("button");
    expect(showMore?.textContent).toBe("Show 3 more");
    await act(async () => showMore?.click());

    const srOnlyChanges = [...moments.querySelectorAll(".sr-only")].map((element) => element.textContent?.trim());
    expect(srOnlyChanges).toEqual([
      "Warmth fell sharply",
      "Warmth fell clearly",
      "Warmth fell slightly",
      "Trust rose sharply",
      "Trust rose clearly",
      "Trust rose slightly",
    ]);

    const visualChanges = [...moments.querySelectorAll('[aria-hidden="true"]')]
      .map((element) => element.textContent?.trim() ?? "")
      .filter((text) => /^(Trust|Warmth) /.test(text));
    expect(visualChanges).toEqual([
      "Warmth ▼▼▼",
      "Warmth ▼▼",
      "Warmth ▼",
      "Trust ▲▲▲",
      "Trust ▲▲",
      "Trust ▲",
    ]);
  } finally {
    await mounted.unmount();
  }
});

it("shows the NPC heading and newest three moments before expanding the rest", async () => {
  const mounted = await mountCard(sessionWith([
    entry({ id: "oldest", turnNumber: 1, text: "Older memory text", socialImpact: { targets: [{ id: "malfoid", warmth: -0.5 }] } }),
    entry({ id: "second", turnNumber: 2, text: "Second-oldest memory", socialImpact: { targets: [{ id: "malfoid", trust: 0.5 }] } }),
    entry({ id: "third", turnNumber: 3, text: "Third memory", socialImpact: { targets: [{ id: "malfoid", respectFear: 1 }] } }),
    entry({ id: "newest", turnNumber: 4, text: "Newest memory", socialImpact: { targets: [{ id: "malfoid", trust: 0.5, warmth: -0.5 }] } }),
  ]));
  try {
    const moments = mounted.host.querySelector<HTMLElement>('[aria-label="Recent moments"]')!;
    expect(mounted.host.textContent).toContain("Malfoid toward Harry");
    expect(mounted.host.querySelector('section[aria-label="Relationship with Malfoid"]')).not.toBeNull();
    expect(mounted.host.textContent).toContain("Turn 4");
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
