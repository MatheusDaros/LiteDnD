// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExpandablePortrait } from "./ExpandablePortrait";

function pointerEvent(type: string, pointerId: number, clientX: number, clientY: number) {
  const event = new Event(type, { bubbles: true });
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    clientX: { value: clientX },
    clientY: { value: clientY },
    button: { value: 0 },
    pointerType: { value: "touch" },
  });
  return event;
}

function setSurfaceSize(surface: HTMLElement, width: number, height: number) {
  Object.defineProperties(surface, {
    clientWidth: { configurable: true, value: width },
    clientHeight: { configurable: true, value: height },
    setPointerCapture: { configurable: true, value: vi.fn() },
  });
}

async function mountPortrait() {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const originalShowModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "close");
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root: Root = createRoot(container);
  await act(async () => {
    root.render(
      <ExpandablePortrait
        src="/portrait.svg"
        alt="Portrait of Aria"
        sizes="128px"
        className="relative size-32"
      />,
    );
  });

  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
      if (originalShowModal) Object.defineProperty(HTMLDialogElement.prototype, "showModal", originalShowModal);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
      if (originalClose) Object.defineProperty(HTMLDialogElement.prototype, "close", originalClose);
      else Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
      vi.unstubAllGlobals();
    },
  };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("ExpandablePortrait", () => {
  it("supports pinch zoom and resets when closed by X, backdrop, or Escape", async () => {
    const view = await mountPortrait();
    try {
      const openButton = view.container.querySelector<HTMLButtonElement>('[aria-label="Expand Portrait of Aria"]')!;
      await act(async () => openButton.click());

      const dialog = view.container.querySelector("dialog")!;
      const surface = dialog.querySelector<HTMLElement>(".touch-none")!;
      setSurfaceSize(surface, 200, 100);
      expect(dialog.getAttribute("aria-label")).toBe("Portrait of Aria");
      expect(surface.className).toContain("touch-none");

      await act(async () => {
        surface.dispatchEvent(pointerEvent("pointerdown", 1, 100, 200));
        surface.dispatchEvent(pointerEvent("pointerdown", 2, 200, 200));
        surface.dispatchEvent(pointerEvent("pointermove", 2, 300, 200));
      });
      expect(dialog.textContent).toContain("200%");

      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Close expanded portrait"]')!.click());
      expect(dialog.open).toBe(false);
      expect(dialog.textContent).toContain("100%");

      await act(async () => openButton.click());
      await act(async () => {
        surface.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      });
      expect(dialog.textContent).toContain("200%");
      await act(async () => {
        const wheel = new Event("wheel", { bubbles: true });
        Object.defineProperty(wheel, "deltaY", { value: -1 });
        surface.dispatchEvent(wheel);
      });
      expect(dialog.textContent).toContain("225%");

      await act(async () => dialog.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      expect(dialog.open).toBe(false);
      expect(dialog.textContent).toContain("100%");

      await act(async () => openButton.click());
      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom in portrait"]')!.click());
      expect(dialog.textContent).toContain("150%");

      const cancel = new Event("cancel", { bubbles: true, cancelable: true });
      await act(async () => {
        dialog.dispatchEvent(cancel);
        dialog.close();
      });
      expect(dialog.open).toBe(false);
      expect(dialog.textContent).toContain("100%");
    } finally {
      await view.unmount();
    }
  });

  it("continues panning with the remaining pointer after a pinch", async () => {
    const view = await mountPortrait();
    try {
      const openButton = view.container.querySelector<HTMLButtonElement>('[aria-label="Expand Portrait of Aria"]')!;
      await act(async () => openButton.click());
      const dialog = view.container.querySelector("dialog")!;
      const surface = dialog.querySelector<HTMLElement>(".touch-none")!;
      setSurfaceSize(surface, 200, 100);

      await act(async () => {
        surface.dispatchEvent(pointerEvent("pointerdown", 1, 50, 50));
        surface.dispatchEvent(pointerEvent("pointerdown", 2, 110, 50));
      });
      await act(async () => surface.dispatchEvent(pointerEvent("pointermove", 2, 170, 50)));
      expect(dialog.textContent).toContain("200%");

      await act(async () => surface.dispatchEvent(pointerEvent("pointerup", 2, 170, 50)));
      await act(async () => surface.dispatchEvent(pointerEvent("pointermove", 1, 80, 50)));
      expect(surface.querySelector<HTMLElement>(".relative.size-full")?.style.transform).toBe("translate(30px) scale(2)");
    } finally {
      await view.unmount();
    }
  });

  it("clamps drag and re-clamps pan when zoom changes", async () => {
    const view = await mountPortrait();
    try {
      const openButton = view.container.querySelector<HTMLButtonElement>('[aria-label="Expand Portrait of Aria"]')!;
      await act(async () => openButton.click());
      const dialog = view.container.querySelector("dialog")!;
      const surface = dialog.querySelector<HTMLElement>(".touch-none")!;
      setSurfaceSize(surface, 200, 100);
      const image = surface.querySelector<HTMLElement>(".relative.size-full")!;

      await act(async () => surface.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
      await act(async () => {
        surface.dispatchEvent(pointerEvent("pointerdown", 1, 0, 0));
        surface.dispatchEvent(pointerEvent("pointermove", 1, 1000, -1000));
      });
      expect(image.style.transform).toBe("translate(100px, -50px) scale(2)");

      await act(async () => surface.dispatchEvent(pointerEvent("pointermove", 1, 990, -1000)));
      expect(image.style.transform).toBe("translate(90px, -50px) scale(2)");

      await act(async () => surface.dispatchEvent(pointerEvent("pointerup", 1, 990, -1000)));
      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom out portrait"]')!.click());
      expect(image.style.transform).toBe("translate(50px, -25px) scale(1.5)");

      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom in portrait"]')!.click());
      await act(async () => {
        surface.dispatchEvent(pointerEvent("pointerdown", 2, 0, 0));
        surface.dispatchEvent(pointerEvent("pointermove", 2, 50, -25));
        surface.dispatchEvent(pointerEvent("pointerup", 2, 50, -25));
      });
      expect(image.style.transform).toBe("translate(100px, -50px) scale(2)");

      await act(async () => {
        surface.dispatchEvent(pointerEvent("pointerdown", 3, 50, 50));
        surface.dispatchEvent(pointerEvent("pointerdown", 4, 130, 50));
        surface.dispatchEvent(pointerEvent("pointermove", 4, 110, 50));
      });
      expect(image.style.transform).toBe("translate(50px, -25px) scale(1.5)");

      await act(async () => dialog.querySelector<HTMLButtonElement>('[aria-label="Zoom out portrait"]')!.click());
      expect(image.style.transform).toBe("translate(0px) scale(1)");
    } finally {
      await view.unmount();
    }
  });

  it("leaves modified keyboard zoom shortcuts to the browser", async () => {
    const view = await mountPortrait();
    try {
      const openButton = view.container.querySelector<HTMLButtonElement>('[aria-label="Expand Portrait of Aria"]')!;
      await act(async () => openButton.click());
      const dialog = view.container.querySelector("dialog")!;
      const event = new KeyboardEvent("keydown", {
        key: "=",
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      });

      await act(async () => dialog.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
      expect(dialog.textContent).toContain("100%");
    } finally {
      await view.unmount();
    }
  });
});
