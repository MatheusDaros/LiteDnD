// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ExpandablePortrait } from "./ExpandablePortrait";
import { ZoomableSceneImage } from "./ZoomableSceneImage";

vi.mock("./useStoredImage", () => ({ useStoredImage: (id?: string) => id ? `data:image/png;base64,${id}` : null }));
vi.mock("next/image", () => ({ default: (props: Record<string, unknown>) => createElement("img", props as never) }));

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

it("keeps a single tap inert and zooms at the point of a second touch tap", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const surface = view.container.querySelector(".touch-none") as HTMLDivElement;
  Object.defineProperties(surface, {
    clientWidth: { configurable: true, value: 200 },
    clientHeight: { configurable: true, value: 100 },
    getBoundingClientRect: { configurable: true, value: () => ({ left: 0, top: 0, width: 200, height: 100 }) },
    setPointerCapture: { configurable: true, value: vi.fn() },
  });
  expect(surface.className).toContain("cursor-default");
  const pointer = (type: string, x: number, y: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "touch" }, clientX: { value: x }, clientY: { value: y } });
    return event;
  };
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 150, 50));
    surface.dispatchEvent(pointer("pointerup", 150, 50));
  });
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(true);
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 150, 50));
    surface.dispatchEvent(pointer("pointerup", 150, 50));
  });
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(false);
  expect(surface.querySelector("img")?.parentElement?.style.transform).toContain("translate(-50px) scale(2)");
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 150, 50));
    surface.dispatchEvent(pointer("pointerup", 150, 50));
    surface.dispatchEvent(pointer("pointerdown", 150, 50));
    surface.dispatchEvent(pointer("pointerup", 150, 50));
  });
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(true);
  await view.cleanup();
});

it("zooms and resets on mouse double-clicks", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const surface = view.container.querySelector(".touch-none") as HTMLDivElement;
  Object.defineProperties(surface, {
    clientWidth: { configurable: true, value: 200 },
    clientHeight: { configurable: true, value: 100 },
    getBoundingClientRect: { configurable: true, value: () => ({ left: 0, top: 0, width: 200, height: 100 }) },
  });
  await act(async () => surface.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 150, clientY: 50 })));
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(false);
  await act(async () => surface.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: 150, clientY: 50 })));
  expect((view.container.querySelector('[aria-label="Zoom out"]') as HTMLButtonElement).disabled).toBe(true);
  await view.cleanup();
});

it("closes on a downward swipe at minimum zoom while preserving left-swipe navigation", async () => {
  const view = await mount();
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  const surface = view.container.querySelector(".touch-none")!;
  Object.defineProperty(surface, "setPointerCapture", { configurable: true, value: vi.fn() });
  const pointer = (type: string, x: number, y: number) => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, { pointerId: { value: 1 }, pointerType: { value: "touch" }, clientX: { value: x }, clientY: { value: y } });
    return event;
  };
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 110, 30));
    surface.dispatchEvent(pointer("pointermove", 105, 140));
    surface.dispatchEvent(pointer("pointerup", 105, 140));
  });
  expect(view.container.querySelector('[aria-label="Illustration of the scene"]')?.hasAttribute("open")).toBe(false);
  await act(async () => { view.container.querySelector<HTMLButtonElement>('button[aria-label^="Enlarge"]')?.click(); });
  await act(async () => {
    surface.dispatchEvent(pointer("pointerdown", 220, 100));
    surface.dispatchEvent(pointer("pointermove", 120, 105));
    surface.dispatchEvent(pointer("pointerup", 120, 105));
  });
  expect(view.container.textContent).toContain("2 / 3");
  await view.cleanup();
});

it("uses the same double-tap-to-zoom interaction in the expanded portrait", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const previousShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const previousClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.setAttribute("open", ""); } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.removeAttribute("open"); } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement(ExpandablePortrait, {
    src: "data:image/png;base64,portrait", alt: "Portrait of Mara", sizes: "20rem", className: "portrait",
  })));
  try {
    await act(async () => { container.querySelector<HTMLButtonElement>('button[aria-label^="Expand"]')?.click(); });
    const surface = container.querySelector(".touch-none") as HTMLDivElement;
    Object.defineProperty(surface, "setPointerCapture", { configurable: true, value: vi.fn() });
    const event = (type: string) => {
      const pointer = new Event(type, { bubbles: true });
      Object.defineProperties(pointer, { pointerId: { value: 4 }, pointerType: { value: "touch" }, clientX: { value: 10 }, clientY: { value: 20 } });
      return pointer;
    };
    await act(async () => {
      surface.dispatchEvent(event("pointerdown")); surface.dispatchEvent(event("pointerup"));
      surface.dispatchEvent(event("pointerdown")); surface.dispatchEvent(event("pointerup"));
    });
    expect((container.querySelector('[aria-label="Zoom out portrait"]') as HTMLButtonElement).disabled).toBe(false);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    if (previousShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", previousShowModal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    if (previousClose) Object.defineProperty(HTMLDialogElement.prototype, "close", previousClose);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
    vi.unstubAllGlobals();
  }
});
