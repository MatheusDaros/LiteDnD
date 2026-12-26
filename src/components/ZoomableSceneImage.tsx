"use client";

/* eslint-disable @next/next/no-img-element -- scene art is a local data URL with unknown intrinsic dimensions. */
import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

const minZoom = 1;
const maxZoom = 5;

function clampZoom(value: number) {
  return Math.min(maxZoom, Math.max(minZoom, value));
}

export function ZoomableSceneImage({ src, alt }: { src: string; alt: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  function close() {
    dialog.current?.close();
  }

  function applyZoom(next: number) {
    const clamped = clampZoom(next);
    setZoom(clamped);
    if (clamped === minZoom) setPan({ x: 0, y: 0 });
  }

  function reset() {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (zoom === minZoom) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    setPan({ x: active.panX + event.clientX - active.x, y: active.panY + event.clientY - active.y });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null;
      setDragging(false);
    }
  }

  function panBy(x: number, y: number) {
    setPan((current) => ({ x: current.x + x, y: current.y + y }));
  }

  function panWithKeyboard(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "0") {
      event.preventDefault();
      reset();
      return;
    }
    if (event.key === "+" || event.key === "=" || event.key === "-" || event.key === "_") {
      event.preventDefault();
      applyZoom(zoom + (event.key === "+" || event.key === "=" ? 0.5 : -0.5));
      return;
    }
    if (zoom === minZoom) return;
    const step = event.shiftKey ? 160 : 60;
    const deltas: Record<string, [number, number]> = {
      ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step],
    };
    const delta = deltas[event.key];
    if (!delta) return;
    event.preventDefault();
    panBy(...delta);
  }

  return (
    <>
      <button type="button" aria-label={`Enlarge ${alt}`} onClick={() => dialog.current?.showModal()}
        className="block cursor-zoom-in rounded-xl outline-none transition focus-visible:ring-2 focus-visible:ring-amber-200/80">
        <img src={src} className="scene-reveal block h-auto max-h-[540px] w-auto max-w-full rounded-xl" alt={alt} />
      </button>
      <dialog ref={dialog} className="modal h-[calc(100dvh-1.5rem)]! w-[calc(100%-1.5rem)]! max-w-6xl overflow-visible!" aria-label={alt}
        onCancel={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}>
        <div className="flex h-full flex-col overflow-hidden rounded-xl">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-800 px-3 py-2.5 sm:px-4">
            <p className="min-w-0 truncate text-sm font-semibold text-stone-100">{alt}</p>
            <div className="flex shrink-0 items-center gap-1">
              <button type="button" className="icon-button" aria-label="Zoom out" disabled={zoom <= minZoom} onClick={() => applyZoom(zoom - 0.5)}>
                <ZoomOut size={17} aria-hidden="true" />
              </button>
              <span className="w-11 text-center text-xs tabular-nums text-stone-400" aria-live="polite">{Math.round(zoom * 100)}%</span>
              <button type="button" className="icon-button" aria-label="Zoom in" disabled={zoom >= maxZoom} onClick={() => applyZoom(zoom + 0.5)}>
                <ZoomIn size={17} aria-hidden="true" />
              </button>
              <button type="button" className="icon-button" aria-label="Reset scene zoom" disabled={zoom === minZoom && pan.x === 0 && pan.y === 0} onClick={reset}>
                <RotateCcw size={16} aria-hidden="true" />
              </button>
              <button type="button" className="icon-button" aria-label="Close scene viewer" onClick={close} autoFocus>
                <X size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className={`relative min-h-0 flex-1 touch-none overflow-hidden bg-black/45 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-200/70 ${zoom > minZoom ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"}`}
            tabIndex={zoom > minZoom ? 0 : -1}
            aria-label={zoom > minZoom ? "Zoomed scene artwork. Use arrow keys to pan, plus or minus to zoom, and zero to reset." : undefined}
            onKeyDown={panWithKeyboard}
            onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
            onDoubleClick={() => applyZoom(zoom > minZoom ? minZoom : 2)}
            onWheel={(event) => applyZoom(zoom + (event.deltaY < 0 ? 0.25 : -0.25))}>
            <div className="grid size-full select-none place-items-center">
              <div className="relative size-full" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: dragging ? "none" : "transform 160ms ease" }}>
                <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-contain" />
              </div>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
