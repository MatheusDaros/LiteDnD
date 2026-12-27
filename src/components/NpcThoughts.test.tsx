// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { CharacterFacts, ChatMessage } from "@/lib/types";
import { NpcThoughts } from "./NpcThoughts";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const person = (id: string, name: string, isPlayer?: boolean): CharacterFacts => ({ id, name, isPlayer, knownFacts: [], ignorantOf: [] });
const characters = [person("pc", "Sabine", true), person("mara", "Mara"), person("oda", "Oda")];
const told: ChatMessage = { id: "g", role: "gm", turnNumber: 1, rawText: "", prose: "Mara shrugs at Sabine.", createdAt: "" };

function mount(message: ChatMessage, onThink: () => Promise<string | null>) {
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (next: ChatMessage) => act(() => root.render(createElement(NpcThoughts, { message: next, characters, onThink })));
  render(message);
  return { host, render, click: () => act(async () => host.querySelector("button")!.click()) };
}

it("offers only the other characters in the turn and keeps a saved thought covered until asked", async () => {
  const onThink = vi.fn();
  const { host, click } = mount({ ...told, thoughts: [{ characterId: "mara", text: "Let him look." }] }, onThink);
  expect(host.querySelectorAll("button")).toHaveLength(1);
  expect(host.textContent).not.toContain("Let him look.");
  await click();
  expect(host.textContent).toContain("Let him look.");
  await click();
  expect(host.textContent).not.toContain("Let him look.");
  expect(onThink).not.toHaveBeenCalled();
});

it("keeps a saved thought reachable after its owner is renamed", () => {
  const { host } = mount({ ...told, prose: "The stranger shrugs.", thoughts: [{ characterId: "mara", text: "Let him look." }] }, vi.fn());
  expect(host.textContent).toContain("Mara");
});

it("can be tried again after a failure", async () => {
  const onThink = vi.fn().mockRejectedValueOnce(new Error("broken")).mockResolvedValueOnce(null);
  const { host, click } = mount(told, onThink);
  await click();
  expect(host.textContent).toContain("could not be written");
  await click();
  expect(host.textContent).toContain("wasn’t part of this moment");
});
