// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { InlineThought } from "@/lib/types";
import { InlineThoughtMarker } from "./InlineThoughtMarker";

it("expands the seed, retries failures inline, and shows a saved monologue without the button", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onDeepen = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValueOnce("The old song returns.");
  let thought: InlineThought = { id: "seed", characterId: "mara", text: "Not now.", offset: 0 };
  const render = () => act(() => root.render(createElement(InlineThoughtMarker, { thought, characterName: "Mara", onDeepen })));
  try {
    render();
    await act(async () => { host.querySelector<HTMLButtonElement>("[aria-label=\"Show Mara's thought\"]")?.click(); });
    expect(host.textContent).toContain("Mara thinks");
    expect(host.textContent).toContain("Not now.");
    expect(host.querySelector("span.italic")).not.toBeNull();
    await act(async () => { host.querySelector<HTMLButtonElement>("button.subtle-button")?.click(); });
    expect(host.textContent).toContain("Couldn’t expand this thought.");
    expect(host.querySelector<HTMLButtonElement>("button.subtle-button")?.textContent).toContain("Retry");
    await act(async () => { host.querySelector<HTMLButtonElement>("button.subtle-button")?.click(); });
    thought = { ...thought, monologue: "The old song returns." };
    render();
    expect(host.textContent).toContain("The old song returns.");
    expect(host.querySelector("button.subtle-button")).toBeNull();
    expect(onDeepen).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("never puts a raw seed or monologue in the normal-play DOM", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onReveal = vi.fn();
  const thought: InlineThought = {
    id: "seed", characterId: "mara", text: "The secret is beneath the west stair.", offset: 0,
    monologue: "I will hide the key before dawn.", shown: "I don't trust him.",
  };
  try {
    await act(async () => root.render(createElement(InlineThoughtMarker, {
      thought, characterName: "Mara", gmMode: false, onReveal,
    })));
    expect(host.textContent).not.toContain(thought.text);
    expect(host.textContent).not.toContain(thought.monologue);
    await act(async () => host.querySelector<HTMLButtonElement>("[aria-label=\"Show Mara's thought\"]")?.click());
    expect(host.textContent).toContain("Mara feels");
    expect(host.textContent).toContain(thought.shown);
    expect(host.textContent).not.toContain(thought.text);
    expect(host.textContent).not.toContain(thought.monologue);
    expect(onReveal).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("reveals on first open and offers a retry after a failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const thought: InlineThought = { id: "seed", characterId: "mara", text: "A private suspicion.", offset: 0, monologue: "An unsafe plan." };
  const onReveal = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("I cannot trust him.");
  try {
    await act(async () => root.render(createElement(InlineThoughtMarker, {
      thought, characterName: "Mara", gmMode: false, onReveal,
    })));
    await act(async () => {
      host.querySelector<HTMLButtonElement>("[aria-label=\"Show Mara's thought\"]")?.click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Couldn’t reveal a safe version of this thought.");
    expect(host.querySelector<HTMLButtonElement>("button.subtle-button")?.textContent).toContain("Try again");
    expect(host.textContent).not.toContain(thought.text);
    expect(host.textContent).not.toContain(thought.monologue);
    await act(async () => {
      host.querySelector<HTMLButtonElement>("button.subtle-button")?.click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("I cannot trust him.");
    expect(host.textContent).not.toContain(thought.text);
    expect(host.textContent).not.toContain(thought.monologue);
    expect(onReveal).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("renders paired single asterisks as safe emphasis and keeps unpaired asterisks literal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const thought: InlineThought = {
    id: "seed", characterId: "mara",
    text: "a * b *c* and *a*; **stars** are literal.",
    offset: 0,
    monologue: "I remember *the vow*; the * is unmatched. <img src=x onerror=alert(1)>",
    shown: "I don't trust the guard.",
  };
  try {
    await act(async () => {
      root.render(createElement(InlineThoughtMarker, { thought, characterName: "Mara", onDeepen: vi.fn() }));
    });
    await act(async () => { host.querySelector<HTMLButtonElement>("[aria-label=\"Show Mara's thought\"]")?.click(); });
    const seed = host.querySelector("span.italic")!;
    expect(seed.firstChild?.textContent).toBe("a * b ");
    expect([...seed.querySelectorAll("em")].map(({ textContent }) => textContent)).toEqual(["c", "a"]);
    expect([...host.querySelectorAll("em")].map(({ textContent }) => textContent)).toEqual(["c", "a", "the vow"]);
    expect(host.textContent).toContain("Player sees: I don't trust the guard.");
    expect(seed.textContent).toContain("a * b c and a; **stars** are literal.");
    expect(host.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(host.querySelector("img")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
