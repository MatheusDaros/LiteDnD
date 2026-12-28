import { notFound } from "next/navigation";
import { ExpandablePortrait } from "@/components/ExpandablePortrait";

export default function PortraitZoomFixturePage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-5 px-6 py-12 text-center">
      <h1 className="text-2xl font-semibold text-stone-100">Portrait zoom test</h1>
      <p className="max-w-lg text-sm text-stone-300">
        Open the portrait, then try two-finger pinch, dragging, double-click, or the mouse wheel.
      </p>
      <ExpandablePortrait
        src="/art/portrait-zoom-fixture.svg"
        alt="Sample portrait of an explorer"
        sizes="224px"
        className="relative block size-56 overflow-hidden rounded-2xl border border-stone-700 shadow-xl"
      />
    </main>
  );
}
