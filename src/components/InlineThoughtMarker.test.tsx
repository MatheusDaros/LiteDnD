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
