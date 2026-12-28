// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ZoomableSceneImage } from "./ZoomableSceneImage";

vi.mock("./useStoredImage", () => ({ useStoredImage: (id?: string) => id ? `data:image/png;base64,${id}` : null }));

async function mount() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(ZoomableSceneImage, {
    src: "data:image/png;base64,one", alt: "Illustration of the scene",
    currentImageId: "one", galleryImageIds: ["one", "two", "three"],
  })));
  return {
    container, root,
    cleanup: async () => {
      await act(async () => root.unmount());
      container.remove();
      if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
      if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
      vi.unstubAllGlobals();
    },
  };
}

it("navigates campaign images with arrows and exposes the story-order position", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  expect(view.container.textContent).toContain("1 / 3");
  await act(async () => { view.container.querySelector('[aria-label="Next scene image"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  expect(view.container.textContent).toContain("2 / 3");
  await act(async () => { view.container.querySelector('[aria-label="Previous scene image"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  expect(view.container.textContent).toContain("1 / 3");
  await view.cleanup();
});

it("navigates with an arrow key while the dialog's Close button has focus", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const close = view.container.querySelector<HTMLButtonElement>('[aria-label="Close scene viewer"]')!;
  close.focus();
  await act(async () => close.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(view.container.textContent).toContain("2 / 3");
  await view.cleanup();
});

it("reopens on the thumbnail's image after browsing the gallery", async () => {
  const view = await mount();
  const thumbnail = view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')!;
  await act(async () => thumbnail.click());
  await act(async () => { view.container.querySelector('[aria-label="Next scene image"]')?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
  expect(view.container.textContent).toContain("2 / 3");
  await act(async () => view.container.querySelector<HTMLButtonElement>('[aria-label="Close scene viewer"]')?.click());
  await act(async () => thumbnail.click());
  expect(view.container.textContent).toContain("1 / 3");
  await view.cleanup();
});

it("navigates campaign images with a horizontal swipe", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const surface = view.container.querySelector(".touch-none")!;
  Object.defineProperty(surface, "setPointerCapture", { configurable: true, value: vi.fn() });
  const pointer = (type: string, pointerId: number, clientX: number, clientY: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, {
      pointerId: { value: pointerId }, clientX: { value: clientX }, clientY: { value: clientY },
    });
    return event;
  };
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 1, 220, 100));
    surface.dispatchEvent(pointer("pointermove", 1, 120, 105));
    surface.dispatchEvent(pointer("pointerup", 1, 120, 105));
  });
  expect(view.container.textContent).toContain("2 / 3");
  await view.cleanup();
});

it("zooms with two pointer contacts", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const surface = view.container.querySelector(".touch-none")!;
  Object.defineProperty(surface, "setPointerCapture", { configurable: true, value: vi.fn() });
  const pointer = (type: string, pointerId: number, clientX: number, clientY: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, {
      pointerId: { value: pointerId }, clientX: { value: clientX }, clientY: { value: clientY },
    });
    return event;
  };
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 1, 10, 20));
    surface.dispatchEvent(pointer("pointerdown", 2, 90, 20));
    surface.dispatchEvent(pointer("pointermove", 2, 170, 20));
  });
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(false);
  await view.cleanup();
});
