// @vitest-environment jsdom
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { WorldBrief } from "@/lib/types";
import { SheetDisplay } from "./SheetStep";
import { WorldBriefStep } from "./WorldBriefStep";

const brief: WorldBrief = {
  era: "The present day",
  history: "A city by the sea.",
  currency: "Coins",
  facets: [],
  locations: [],
  startingCharacters: [],
  publicFigures: [],
  factions: [],
};

async function render(element: ReactNode, run: (container: HTMLElement) => Promise<void>) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(createElement("div", null, element)); });
    await run(container);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.unstubAllGlobals();
  }
}

it("uses a multiline world-brief editor and submits by shortcut or Apply", async () => {
  const onIterate = vi.fn().mockResolvedValue(undefined);
  function Harness() {
    const [instruction, setInstruction] = useState("Add a hidden garden.");
    return <WorldBriefStep brief={brief} status="ready" stale={false} iterating={false} replies={[]} iterationError=""
      portraits={{}} portraitBusy={{}} hasKey onPaint={() => {}} busy={false} instruction={instruction}
      onInstructionChange={setInstruction} onIterate={onIterate} onRegenerate={() => {}} />;
  }
  await render(createElement(Harness), async (container) => {
    const editor = container.querySelector<HTMLTextAreaElement>('[aria-label="Direct a change to the world brief"]')!;
    expect(editor.rows).toBe(1);
    expect(editor.className).toContain("field-sizing-content");
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onIterate).not.toHaveBeenCalled();
    await act(async () => {
      editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true }));
    });
    expect(onIterate).toHaveBeenCalledOnce();
    await act(async () => { container.querySelector<HTMLButtonElement>('[aria-label="Apply change"]')!.click(); });
    expect(onIterate).toHaveBeenCalledTimes(2);
  });
});

it("formats starting inventory responsively without splitting words", async () => {
  const proposal = {
    mechanics: {
      abilityScores: { str: 10, dex: 14, con: 10, int: 10, wis: 10, cha: 10 },
      proficiencyBonus: 2, skills: [], feats: [], growthLog: [], progress: [], powerSummary: "",
    },
    startingInventory: [
      { name: "Ironwood shield", quantity: 2, description: "A shield with a carved oak face." },
      { name: "Locket", quantity: 1, description: "A keepsake." },
    ],
  };
  await render(createElement(SheetDisplay, { proposal }), async (container) => {
    const list = Array.from(container.querySelectorAll("h3")).find((heading) => heading.textContent === "Starting inventory")!.nextElementSibling as HTMLUListElement;
    expect(list.className).toContain("min-[420px]:grid-cols-2");
    expect(list.children[0].textContent).toContain("Ironwood shield ×2");
    expect(list.children[0].textContent).toContain("A shield with a carved oak face.");
    expect(list.children[1].textContent).toContain("Locket");
    expect(list.children[1].textContent).not.toContain("×1");
    expect((list.children[0].firstElementChild as HTMLElement).className).toContain("font-semibold");
    expect((list.children[0].firstElementChild as HTMLElement).className).toContain("break-normal");
  });
});
