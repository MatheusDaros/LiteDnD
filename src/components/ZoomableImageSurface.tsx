"use client";

/* eslint-disable @next/next/no-img-element -- stored image data has unknown intrinsic dimensions. */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

const minZoom = 1;
const maxZoom = 5;

function clampZoom(value: number) {
  return Math.min(maxZoom, Math.max(minZoom, value));
}

export type ZoomableImageControls = {
  zoom: number;
  pan: { x: number; y: number };
  applyZoom: (value: number) => void;
  reset: () => void;
  surface: ReactNode;
  onKeyDown: (event: KeyboardEvent<HTMLDialogElement>) => void;
};

export function ZoomableImageSurface({
  src,
  imageAlt = "",
  resetKey,
  surfaceClassName = "relative min-h-0 flex-1 touch-none overflow-hidden bg-black/45 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-200/70",
  surfaceStyle,
  zoomedLabel = "Zoomed image. Use arrow keys to pan, plus or minus to zoom, and zero to reset.",
  canNavigatePrevious = false,
  canNavigateNext = false,
  onNavigate,
  onDismiss,
  children,
}: {
  src?: string | null;
  imageAlt?: string;
  resetKey?: string;
  surfaceClassName?: string;
  surfaceStyle?: CSSProperties;
  zoomedLabel?: string;
  canNavigatePrevious?: boolean;
  canNavigateNext?: boolean;
  onNavigate?: (direction: -1 | 1, reset: () => void) => void;
  onDismiss?: (reset: () => void) => void;
  children: (controls: ZoomableImageControls) => ReactNode;
}) {
  const drag = useRef<{ pointerId: number; x: number; y: number; panX: number; panY: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; zoom: number } | null>(null);
  const swipe = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const tap = useRef<{ pointerId: number; x: number; y: number; startedAt: number } | null>(null);
  const lastTouchTap = useRef<{ x: number; y: number; at: number } | null>(null);
  const lastTouchAt = useRef(0);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(minZoom);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const reset = useCallback(() => {
    setZoom(minZoom);
    setPan({ x: 0, y: 0 });
    setDragging(false);
    drag.current = null;
    pointers.current.clear();
    pinch.current = null;
    swipe.current = null;
    tap.current = null;
    lastTouchTap.current = null;
  }, []);

  useEffect(() => {
    reset();
  }, [reset, resetKey]);

  function applyZoom(next: number) {
    const clamped = clampZoom(next);
    setZoom(clamped);
    setPan((current) => clampPan(current, clamped));
  }

  function clampPan(value: { x: number; y: number }, zoomValue: number) {
    const width = surfaceRef.current?.clientWidth ?? 0;
    const height = surfaceRef.current?.clientHeight ?? 0;
    const maxX = Math.max(0, (zoomValue - minZoom) * width / 2);
    const maxY = Math.max(0, (zoomValue - minZoom) * height / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, value.x)),
      y: Math.min(maxY, Math.max(-maxY, value.y)),
    };
  }

  function startPointer(event: PointerEvent<HTMLDivElement>) {
    const activePointers = pointers.current;
    if (activePointers.size === 0 && event.pointerType === "touch") {
      tap.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, startedAt: performance.now() };
      lastTouchAt.current = performance.now();
    }
    else tap.current = null;
    activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture?.(event.pointerId);
    if (activePointers.size >= 2) {
      lastTouchTap.current = null;
      const [first, second] = [...activePointers.values()];
      pinch.current = { distance: Math.hypot(first.x - second.x, first.y - second.y), zoom };
      drag.current = null;
      swipe.current = null;
      setDragging(false);
      return;
    }
    if (zoom > minZoom) {
      drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
      setDragging(true);
    } else {
      swipe.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    }
  }

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    if (tap.current?.pointerId === event.pointerId && Math.hypot(event.clientX - tap.current.x, event.clientY - tap.current.y) >= 8) {
      tap.current = null;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size >= 2 && pinch.current) {
      const [first, second] = [...pointers.current.values()];
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      const next = clampZoom(pinch.current.zoom * distance / Math.max(1, pinch.current.distance));
      setZoom(next);
      setPan((current) => clampPan(current, next));
      return;
    }
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const raw = {
      x: active.panX + event.clientX - active.x,
      y: active.panY + event.clientY - active.y,
    };
    const clamped = clampPan(raw, zoom);
    if (clamped.x !== raw.x || clamped.y !== raw.y) {
      drag.current = {
        ...active,
        panX: clamped.x - (event.clientX - active.x),
        panY: clamped.y - (event.clientY - active.y),
      };
    }
    setPan(clamped);
  }

  function endPointer(event: PointerEvent<HTMLDivElement>) {
    const tapStart = event.type !== "pointercancel" && tap.current?.pointerId === event.pointerId ? tap.current : null;
    const swipeStart = swipe.current?.pointerId === event.pointerId ? swipe.current : null;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    const remainingPointers = [...pointers.current.entries()];
    if (remainingPointers.length === 1 && zoom > minZoom) {
      const [pointerId, position] = remainingPointers[0];
      drag.current = { pointerId, x: position.x, y: position.y, panX: pan.x, panY: pan.y };
      swipe.current = null;
      setDragging(true);
    }
    if (swipeStart && zoom === minZoom) {
      const dx = event.clientX - swipeStart.x;
      const dy = event.clientY - swipeStart.y;
      if (dy > 80 && dy > Math.abs(dx) * 1.2) onDismiss?.(reset);
      else if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.2) onNavigate?.(dx < 0 ? 1 : -1, reset);
    }
    if (swipe.current?.pointerId === event.pointerId) swipe.current = null;
    if (drag.current?.pointerId === event.pointerId) {
      drag.current = null;
      setDragging(false);
    }
    tap.current = null;
    if (tapStart) {
      const endedAt = performance.now();
      const validTap = endedAt - tapStart.startedAt <= 300 && Math.hypot(event.clientX - tapStart.x, event.clientY - tapStart.y) < 8;
      const previousTap = lastTouchTap.current;
      if (validTap && previousTap && endedAt - previousTap.at <= 300
        && Math.hypot(event.clientX - previousTap.x, event.clientY - previousTap.y) <= 24) {
        lastTouchTap.current = null;
        if (zoom > minZoom) reset();
        else {
          const rect = surfaceRef.current?.getBoundingClientRect();
          if (rect) {
            const nextZoom = 2;
            const x = event.clientX - rect.left - rect.width / 2;
            const y = event.clientY - rect.top - rect.height / 2;
            setZoom(nextZoom);
            setPan(clampPan({ x: x * (1 - nextZoom), y: y * (1 - nextZoom) }, nextZoom));
          } else applyZoom(2);
        }
      } else {
        lastTouchTap.current = validTap ? { x: event.clientX, y: event.clientY, at: endedAt } : null;
      }
    }
  }

  function panWithKeyboard(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (zoom === minZoom && event.key === "ArrowLeft" && canNavigatePrevious) {
      event.preventDefault();
      onNavigate?.(-1, reset);
      return;
    }
    if (zoom === minZoom && event.key === "ArrowRight" && canNavigateNext) {
      event.preventDefault();
      onNavigate?.(1, reset);
      return;
    }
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
    setPan((current) => clampPan({
      x: current.x + delta[0],
      y: current.y + delta[1],
    }, zoom));
  }

  const surface = (
    <div ref={surfaceRef} className={`${surfaceClassName} ${zoom > minZoom ? "cursor-grab active:cursor-grabbing" : "cursor-default"}`}
      style={surfaceStyle}
      tabIndex={zoom > minZoom ? 0 : -1}
      aria-label={zoom > minZoom ? zoomedLabel : undefined}
      onPointerDown={startPointer}
      onPointerMove={movePointer}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onDoubleClick={(event) => {
        if (performance.now() - lastTouchAt.current < 300) return;
        if (zoom > minZoom) reset();
        else {
          const rect = surfaceRef.current?.getBoundingClientRect();
          if (!rect) return;
          const nextZoom = 2;
          const x = event.clientX - rect.left - rect.width / 2;
          const y = event.clientY - rect.top - rect.height / 2;
          setZoom(nextZoom);
          setPan(clampPan({ x: x * (1 - nextZoom), y: y * (1 - nextZoom) }, nextZoom));
        }
      }}
      onWheel={(event) => applyZoom(zoom + (event.deltaY < 0 ? 0.25 : -0.25))}>
      <div className="grid size-full select-none place-items-center">
        <div className="relative size-full" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: dragging ? "none" : "transform 160ms ease" }}>
          {src && <img src={src} alt={imageAlt} draggable={false} className="absolute inset-0 size-full object-contain" />}
        </div>
      </div>
    </div>
  );

  return children({ zoom, pan, applyZoom, reset, surface, onKeyDown: panWithKeyboard });
}
