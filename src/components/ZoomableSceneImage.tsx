"use client";

/* eslint-disable @next/next/no-img-element -- scene art is a local data URL with unknown intrinsic dimensions. */
import { RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useStoredImage } from "./useStoredImage";
import { ZoomableImageSurface } from "./ZoomableImageSurface";

export function ZoomableSceneImage({ src, alt, currentImageId, galleryImageIds = [] }: {
  src: string;
  alt: string;
  currentImageId?: string;
  galleryImageIds?: string[];
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initialIndex = Math.max(0, galleryImageIds.indexOf(currentImageId ?? ""));
  const galleryImageKey = JSON.stringify(galleryImageIds);
  const [index, setIndex] = useState(initialIndex);
  const safeIndex = galleryImageIds.length ? Math.min(index, galleryImageIds.length - 1) : 0;
  const activeId = galleryImageIds[safeIndex] ?? currentImageId;
  const storedImage = useStoredImage(activeId);
  const activeSrc = activeId === currentImageId ? src : storedImage;

  useEffect(() => {
    setIndex(initialIndex);
  }, [currentImageId, galleryImageKey, initialIndex]);

  function close(reset: () => void) {
    reset();
    dialog.current?.close();
  }

  function navigate(delta: -1 | 1, reset: () => void) {
    if (galleryImageIds.length < 2) return;
    const next = Math.min(galleryImageIds.length - 1, Math.max(0, safeIndex + delta));
    if (next === safeIndex) return;
    setIndex(next);
    reset();
  }

  return (
    <ZoomableImageSurface src={activeSrc} resetKey={`${currentImageId}:${galleryImageKey}:${safeIndex}`}
      surfaceClassName="relative min-h-0 flex-1 touch-none overflow-hidden bg-black/45 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-200/70"
      zoomedLabel="Zoomed scene artwork. Use arrow keys to pan, plus or minus to zoom, and zero to reset."
      canNavigatePrevious={safeIndex > 0} canNavigateNext={safeIndex < galleryImageIds.length - 1} onNavigate={navigate} onDismiss={close}>
      {({ zoom, pan, applyZoom, reset, surface, onKeyDown }) => (
        <>
          <button type="button" aria-label={`Enlarge ${alt}`} onClick={() => {
            setIndex(initialIndex);
            reset();
            dialog.current?.showModal();
          }}
            className="block cursor-zoom-in rounded-xl outline-none transition focus-visible:ring-2 focus-visible:ring-amber-200/80">
            <img src={src} className="scene-reveal block h-auto max-h-[540px] w-auto max-w-full rounded-xl" alt={alt} />
          </button>
          <dialog ref={dialog} className="modal h-[calc(100dvh-1.5rem)]! w-[calc(100%-1.5rem)]! max-w-6xl overflow-visible!" aria-label={alt}
            onCancel={(event) => event.stopPropagation()}
            onClose={reset}
            onKeyDown={onKeyDown}
            onClick={(event) => {
              if (event.target === event.currentTarget) close(reset);
            }}>
            <div className="flex h-full flex-col overflow-hidden rounded-xl">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-800 px-3 py-2.5 sm:px-4">
                <p className="min-w-0 truncate text-sm font-semibold text-stone-100">{alt}</p>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className="icon-button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => applyZoom(zoom - 0.5)}>
                    <ZoomOut size={17} aria-hidden="true" />
                  </button>
                  <span className="w-11 text-center text-xs tabular-nums text-stone-400" aria-live="polite">{Math.round(zoom * 100)}%</span>
                  <button type="button" className="icon-button" aria-label="Zoom in" disabled={zoom >= 5} onClick={() => applyZoom(zoom + 0.5)}>
                    <ZoomIn size={17} aria-hidden="true" />
                  </button>
                  <button type="button" className="icon-button" aria-label="Reset scene zoom" disabled={zoom === 1 && pan.x === 0 && pan.y === 0} onClick={reset}>
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                  {galleryImageIds.length > 1 && <>
                    <button type="button" className="icon-button" aria-label="Previous scene image" disabled={safeIndex <= 0} onClick={() => navigate(-1, reset)}>
                      <span aria-hidden="true">‹</span>
                    </button>
                    <span className="min-w-10 text-center text-xs tabular-nums text-stone-400" aria-live="polite">{safeIndex + 1} / {galleryImageIds.length}</span>
                    <button type="button" className="icon-button" aria-label="Next scene image" disabled={safeIndex >= galleryImageIds.length - 1} onClick={() => navigate(1, reset)}>
                      <span aria-hidden="true">›</span>
                    </button>
                  </>}
                  <button type="button" className="icon-button" aria-label="Close scene viewer" onClick={() => close(reset)} autoFocus>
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
