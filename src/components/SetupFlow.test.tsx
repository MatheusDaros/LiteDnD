// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { SetupDraft, SetupDraftWriter } from "@/lib/setupDraft";
import type { CharacterSetupProperties } from "@/lib/types";
import { SetupFlow } from "./SetupFlow";

const writer = vi.hoisted(() => ({ saveText: vi.fn(), saveArt: vi.fn() }));
vi.mock("@/lib/setupDraft", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/setupDraft")>()),
  openSetupDraftWriter: (): SetupDraftWriter => ({ ...writer, clear: vi.fn() }) as unknown as SetupDraftWriter,
}));

const draft: SetupDraft = {
  text: {
    version: 1, step: 5, difficulty: "normal", sheetDifficulty: "normal", sheetInputKey: "", world: "A coastal city.",
    sheet: {
      explanation: "A nimble courier.", adjustments: [], startingInventory: [],
      mechanics: { abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 }, proficiencyBonus: 2, skills: [], feats: [], growthLog: [], progress: [], powerSummary: "" },
    },
    briefReplies: [], playingAsSeed: "", customDraft: "", customGender: "", character: "A courier.", properties: {},
    measurementSystems: { height: "metric", weight: "metric" }, measurementCanonicals: { height: undefined, weight: undefined },
    chats: { world: [], character: [] }, inputs: { world: "", character: "" }, briefInstruction: "", sheetInstruction: "Make me sneakier",
  },
  art: { briefPortraits: {} },
};

async function withSetup(props: Partial<ComponentProps<typeof SetupFlow>>, run: (container: HTMLElement) => Promise<void>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(createElement(SetupFlow, { initialDraft: draft, hasKey: true, ...props } as ComponentProps<typeof SetupFlow>)); });
    await run(container);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
}

it("keeps a failed sheet tweak and says it failed", async () => {
  writer.saveText.mockResolvedValue(undefined);
  writer.saveArt.mockResolvedValue(undefined);
  const onDeriveSheet = vi.fn().mockRejectedValue(new Error("offline"));
  await withSetup({ onDeriveSheet }, async (container) => {
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Apply sheet revision"]')!.click(); });
    expect(onDeriveSheet).toHaveBeenCalledOnce();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("could not be revised");
    expect(container.querySelector<HTMLTextAreaElement>("#sheet-tweak")!.value).toBe("Make me sneakier");
    expect(container.textContent).toContain("A nimble courier.");
  });
});

async function applyCharacterDraftGender(currentGender: string | undefined, draftedProperties: CharacterSetupProperties | undefined) {
  const initialDraft: SetupDraft = {
    ...draft,
    text: {
      ...draft.text,
      step: 3,
      character: "A courier.",
      properties: currentGender ? { gender: currentGender } : {},
      inputs: { world: "", character: "Make this character more daring." },
    },
  };
  const onAssistant = vi.fn().mockResolvedValue({
    reply: "Updated the character.",
    draftChanged: true,
    draft: "A daring courier.",
    characterProperties: draftedProperties,
  });
  await withSetup({ initialDraft, onAssistant }, async (container) => {
    await act(async () => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
    const gender = container.querySelector<HTMLSelectElement>('select[required]')!;
    expect(gender.value).toBe(currentGender ?? draftedProperties?.gender ?? "");
  });
}

it("fills gender from a character assistant draft", async () => {
  await applyCharacterDraftGender(undefined, { gender: "Male" });
});

it("does not overwrite a player-selected gender with a character draft", async () => {
  await applyCharacterDraftGender("Female", { gender: "Male" });
});

it("leaves gender empty when the character draft omits it", async () => {
  await applyCharacterDraftGender(undefined, {});
});

it("shows a failed draft autosave until that part saves", async () => {
  writer.saveText.mockRejectedValue(new Error("quota"));
  writer.saveArt.mockResolvedValue(undefined);
  await withSetup({}, async (container) => {
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    expect(container.textContent).toContain("Draft not saved");

    writer.saveText.mockResolvedValue(undefined);
    const back = Array.from(container.querySelectorAll("button")).find(({ textContent }) => textContent?.includes("Back"))!;
    await act(async () => { back.click(); });
    await act(async () => { window.dispatchEvent(new Event("pagehide")); });
    expect(container.textContent).not.toContain("Draft not saved");
  });
});
