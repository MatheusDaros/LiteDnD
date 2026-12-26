import { useEffect, useRef } from "react";
import { notifyTurnReady } from "@/lib/turnAlert";

/** Marks the tab, and optionally notifies, when work finishes while the player is elsewhere. */
export function useTurnReadyTitle(working: boolean, title: string, message: string) {
  const wasWorking = useRef(working);

  useEffect(() => {
    const finished = wasWorking.current && !working;
    wasWorking.current = working;
    if (!finished || document.visibilityState === "visible") return;
    const marked = document.title.startsWith("● ");
    const original = document.title;
    document.title = `● ${message}`;
    void notifyTurnReady(title, message).catch((error) => console.error("The turn alert could not be shown", error));
    if (marked) return;
    const restore = () => {
      if (document.visibilityState !== "visible") return;
      document.title = original;
      document.removeEventListener("visibilitychange", restore);
    };
    document.addEventListener("visibilitychange", restore);
    // Not removed on re-render: the title must be restored even if the campaign changes meanwhile.
  }, [working, title, message]);
}
