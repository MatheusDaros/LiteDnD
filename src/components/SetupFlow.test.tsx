// @vitest-environment jsdom
import { act, createElement, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { SetupDraft, SetupDraftWriter } from "@/lib/setupDraft";
import type { CharacterSetupProperties, WorldBrief } from "@/lib/types";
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

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

it("lets later assistant results replace an assistant-set gender", async () => {
  writer.saveText.mockResolvedValue(undefined);
  writer.saveArt.mockResolvedValue(undefined);
  const initialDraft: SetupDraft = {
    ...draft,
    text: { ...draft.text, step: 3, character: "A courier.", properties: {}, inputs: { world: "", character: "Set a gender." } },
  };
  const onAssistant = vi.fn()
    .mockResolvedValueOnce({ reply: "A man.", draftChanged: false, draft: "", characterProperties: { gender: "Male" } })
    .mockResolvedValueOnce({ reply: "A woman.", draftChanged: false, draft: "", characterProperties: { gender: "Female" } });
  await withSetup({ initialDraft, onAssistant }, async (container) => {
    const submit = container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const input = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask the character assistant"]')!;
    const gender = container.querySelector<HTMLSelectElement>('select[required]')!;
    await act(async () => { submit.click(); });
    expect(gender.value).toBe("Male");

    await act(async () => {
      setTextareaValue(input, "Change the gender.");
      submit.click();
    });
    expect(onAssistant).toHaveBeenCalledTimes(2);
    expect(gender.value).toBe("Female");
  });
});

it("restores assistant gender provenance when a revised brief removes the selected preset", async () => {
  writer.saveText.mockResolvedValue(undefined);
  writer.saveArt.mockResolvedValue(undefined);
  const brief: WorldBrief = {
    era: "A rain-soaked city.", history: "Old families still run the harbor.", currency: "Crowns",
    facets: [], locations: [], startingCharacters: [{ name: "Mara Vale", summary: "A harbor courier." }],
    publicFigures: [], factions: [],
  };
  const initialDraft: SetupDraft = {
    ...draft,
    text: {
      ...draft.text, step: 3, world: "A coastal city.", character: "A courier.",
      briefState: { brief, seed: "A coastal city." },
      inputs: { world: "", character: "Give this character a gender." },
    },
  };
  const revisedBrief = { ...brief, startingCharacters: [] };
  const onAssistant = vi.fn()
    .mockResolvedValueOnce({ reply: "Male.", draftChanged: false, draft: "", characterProperties: { gender: "Male" } })
    .mockResolvedValueOnce({ reply: "Female.", draftChanged: false, draft: "", characterProperties: { gender: "Female" } });
  const onReviseWorldBrief = vi.fn().mockResolvedValue({ brief: revisedBrief, reply: "Mara is no longer in the starting cast." });
  await withSetup({
    initialDraft, onAssistant, onReviseWorldBrief, onCharacterSuggestions: vi.fn().mockResolvedValue([]),
  }, async (container) => {
    const submitAssistant = () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const assistantInput = () => container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Ask the character assistant"]')!;
    const assistantGender = container.querySelector<HTMLSelectElement>('select[required]')!;
    await act(async () => { submitAssistant().click(); });
    expect(assistantGender.value).toBe("Male");

    await act(async () => {
      container.querySelector<HTMLButtonElement>('section[aria-label="Play as a starting character"] button[aria-pressed="false"]')!.click();
    });
    const presetGender = container.querySelector<HTMLSelectElement>('section[aria-label="Your starting character"] select')!;
    await act(async () => {
      presetGender.value = "Female";
      presetGender.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(presetGender.value).toBe("Female");

    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.includes("Back"))?.click();
    });
    const briefInstruction = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="Direct a change to the world brief"]')!;
    await act(async () => {
      setTextareaValue(briefInstruction, "Remove Mara from the starting cast.");
      briefInstruction.form?.requestSubmit();
    });
    await vi.waitFor(() => expect(onReviseWorldBrief).toHaveBeenCalledOnce());
    await act(async () => { await Promise.resolve(); });

    await act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>("button"))
        .find((button) => button.textContent?.includes("Next"))?.click();
    });
    const restoredGender = container.querySelector<HTMLSelectElement>('select[required]')!;
    expect(restoredGender.value).toBe("Male");
    const input = assistantInput();
    await act(async () => {
      setTextareaValue(input, "Change the character's gender.");
      submitAssistant().click();
    });
    expect(onAssistant).toHaveBeenCalledTimes(2);
    expect(restoredGender.value).toBe("Female");
  });
});

it("keeps a player-selected gender against a later assistant result", async () => {
  writer.saveText.mockResolvedValue(undefined);
  writer.saveArt.mockResolvedValue(undefined);
  const initialDraft: SetupDraft = {
    ...draft,
    text: { ...draft.text, step: 3, character: "A courier.", properties: {}, inputs: { world: "", character: "Set a gender." } },
  };
  const onAssistant = vi.fn().mockResolvedValue({
    reply: "A man.", draftChanged: false, draft: "", characterProperties: { gender: "Male" },
  });
  await withSetup({ initialDraft, onAssistant }, async (container) => {
    const gender = container.querySelector<HTMLSelectElement>('select[required]')!;
    await act(async () => {
      gender.value = "Female";
      gender.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => { container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
    expect(gender.value).toBe("Female");
  });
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
