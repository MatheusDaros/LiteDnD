// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { CharacterFacts } from "@/lib/types";
import { CharacterPortrait } from "./CharacterPortrait";

vi.mock("./useStoredImage", () => ({ useStoredImage: (id?: string) => id ? "data:image/png;base64,AAAA" : null }));

const character: CharacterFacts = {
  id: "malfoid", name: "Malfoid", role: "witch", isPlayer: false,
  knownFacts: [], ignorantOf: [], referenceImageId: "portrait",
};

async function mount(pending: boolean, generate = vi.fn().mockResolvedValue(undefined), characterOverride = character) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(createElement(CharacterPortrait, {
      character: characterOverride, savePortrait: async () => {}, generateTurnarounds: generate, locked: false, turnaroundPending: pending,
    }));
  });
  return { container, root, generate };
}

it("shows a disabled in-flight status that remains visible after reopening the portrait view", async () => {
  const generate = vi.fn().mockResolvedValue(undefined);
  const first = await mount(true, generate);
  expect(first.container.textContent).toContain("Generating reference views…");
  const generating = Array.from(first.container.querySelectorAll<HTMLButtonElement>("button[disabled]"))
    .find((button) => button.textContent?.includes("Generating"));
  expect(generating?.textContent).toContain("Generating");
  expect(first.container.querySelector("svg.animate-spin")).not.toBeNull();
  await act(async () => { generating?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  expect(generate).not.toHaveBeenCalled();
  await act(async () => { first.root.unmount(); first.container.remove(); });

  const reopened = await mount(true, generate);
  expect(reopened.container.textContent).toContain("Generating reference views…");
  expect(Array.from(reopened.container.querySelectorAll<HTMLButtonElement>("button[disabled]"))
    .find((button) => button.textContent?.includes("Generating"))?.textContent).toContain("Generating");
  expect(generate).not.toHaveBeenCalled();
  await act(async () => { reopened.root.unmount(); reopened.container.remove(); });
  vi.unstubAllGlobals();
});

it("shows a retryable failure without an in-progress error", async () => {
  const generate = vi.fn().mockRejectedValue(new Error("The references failed to save."));
  const view = await mount(false, generate);
  const button = Array.from(view.container.querySelectorAll("button")).find(({ textContent }) => textContent?.includes("Generate views"));
  await act(async () => { button?.click(); });
  expect(view.container.textContent).toContain("The references failed to save.");
  expect(view.container.textContent).not.toContain("one may already be in progress");
  expect(generate).toHaveBeenCalledOnce();
  await act(async () => { view.root.unmount(); view.container.remove(); });
  vi.unstubAllGlobals();
});

it("keeps completed reference views visible and allows regeneration", async () => {
  const generate = vi.fn().mockResolvedValue(undefined);
  const view = await mount(false, generate, { ...character, turnaroundImageIds: ["front"] });
  const button = Array.from(view.container.querySelectorAll("button")).find(({ textContent }) => textContent?.includes("Regenerate views"));
  expect(view.container.querySelector('[alt="front reference view of Malfoid"]')).not.toBeNull();
  const strip = view.container.querySelector(".overflow-x-auto.snap-x.snap-mandatory");
  expect(strip?.querySelector(".snap-start")).not.toBeNull();
  await act(async () => { button?.click(); });
  expect(generate).toHaveBeenCalledOnce();
  expect(button?.disabled).toBe(false);
  await act(async () => { view.root.unmount(); view.container.remove(); });
  vi.unstubAllGlobals();
});
