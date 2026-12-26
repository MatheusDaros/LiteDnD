import { expect, it } from "vitest";
import { sceneExcerpt } from "./SideDrawer";

it("shows the scene as plain words, without speech tags or emphasis marks", () => {
  expect(sceneExcerpt('She stops. <speech speaker="Sabine Vale" emotion="steady" tone="plain">“Pell?”</speech> *A latch* **slides**.'))
    .toBe("She stops. “Pell?” A latch slides.");
});
