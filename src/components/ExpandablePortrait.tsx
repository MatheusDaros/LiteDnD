"use client";

import { X } from "lucide-react";
import Image from "next/image";
import { useRef } from "react";

export function ExpandablePortrait({ src, alt, sizes, className }: {
  src: string;
  alt: string;
  sizes: string;
  className: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  function close() {
    dialog.current?.close();
  }

  return (
    <>
      <button type="button" aria-label={`Expand ${alt}`} onClick={() => dialog.current?.showModal()}
        className={`${className} cursor-zoom-in transition-transform hover:scale-[1.02] focus-visible:scale-[1.02]`}>
        <Image src={src} fill sizes={sizes} unoptimized className="object-cover" alt={alt} />
      </button>
      <dialog ref={dialog} className="modal w-[calc(100%-1.5rem)]! max-w-4xl overflow-visible!" aria-label={alt}
        onCancel={(event) => event.stopPropagation()}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}>
        <div className="flex max-h-[calc(100dvh-1.75rem)] flex-col overflow-hidden rounded-xl">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-stone-800 px-4 py-3">
            <p className="min-w-0 truncate text-sm font-semibold text-stone-100">{alt}</p>
            <button type="button" className="icon-button" aria-label="Close expanded portrait" onClick={close} autoFocus>
              <X size={17} aria-hidden="true" />
            </button>
          </div>
          <div className="relative shrink-0 bg-black/35" style={{ height: "min(76dvh, 54rem)" }}>
            <Image src={src} fill sizes="(max-width: 896px) 100vw, 896px" unoptimized className="object-contain" alt="" />
          </div>
        </div>
      </dialog>
    </>
  );
}
