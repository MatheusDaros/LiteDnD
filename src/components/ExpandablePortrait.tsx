"use client";

import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import Image from "next/image";
import { useRef } from "react";
import { ZoomableImageSurface } from "./ZoomableImageSurface";

export function ExpandablePortrait({ src, alt, sizes, className }: {
  src: string;
  alt: string;
  sizes: string;
  className: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <ZoomableImageSurface src={src} resetKey={src} surfaceClassName="relative min-h-0 touch-none overflow-hidden bg-black/35"
      surfaceStyle={{ height: "min(76dvh, 54rem)" }}
      zoomedLabel="Zoomed portrait. Use arrow keys to pan, plus or minus to zoom, and zero to reset."
      onDismiss={(reset) => { reset(); dialog.current?.close(); }}>
      {({ zoom, pan, applyZoom, reset, surface, onKeyDown }) => (
        <>
          <button type="button" aria-label={`Expand ${alt}`} onClick={() => {
            reset();
            dialog.current?.showModal();
          }}
            className={`${className} cursor-zoom-in transition-transform hover:scale-[1.02] focus-visible:scale-[1.02]`}>
            <Image src={src} fill sizes={sizes} unoptimized className="object-cover" alt={alt} />
          </button>
          <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-4xl overflow-visible!" aria-label={alt}
            onCancel={(event) => event.stopPropagation()}
            onClose={reset}
            onKeyDown={onKeyDown}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                reset();
                dialog.current?.close();
              }
            }}>
            <div className="flex max-h-[calc(100dvh-1.75rem)] flex-col overflow-hidden rounded-xl">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-800 px-3 py-3 sm:px-4">
                <p className="min-w-0 truncate text-sm font-semibold text-stone-100">{alt}</p>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className="icon-button" aria-label="Zoom out portrait" disabled={zoom <= 1} onClick={() => applyZoom(zoom - 0.5)}>
                    <ZoomOut size={17} aria-hidden="true" />
                  </button>
                  <span className="w-11 text-center text-xs tabular-nums text-stone-400" aria-live="polite">{Math.round(zoom * 100)}%</span>
                  <button type="button" className="icon-button" aria-label="Zoom in portrait" disabled={zoom >= 5} onClick={() => applyZoom(zoom + 0.5)}>
                    <ZoomIn size={17} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-button" aria-label="Reset portrait zoom" disabled={zoom === 1 && pan.x === 0 && pan.y === 0} onClick={reset}>
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-button" aria-label="Close expanded portrait" onClick={() => {
                    reset();
                    dialog.current?.close();
                  }} autoFocus>
                    <X size={17} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {surface}
            </div>
          </dialog>
        </>
      )}
    </ZoomableImageSurface>
  );
}
