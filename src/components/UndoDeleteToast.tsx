import { useEffect, useRef } from "react";

const UNDO_DELETE_MS = 7000;

/** Nothing is deleted until the undo window closes, so closing the tab in time keeps the campaign. */
export function UndoDeleteToast({ title, onUndo, onExpire }: {
  title: string;
  onUndo: () => void;
  /** Returns false when the deletion cannot run yet; it is then tried again. */
  onExpire: () => boolean;
}) {
  const expire = useRef(onExpire);
  useEffect(() => { expire.current = onExpire; });
  useEffect(() => {
    let timer = window.setTimeout(function remove() {
      if (!expire.current()) timer = window.setTimeout(remove, 1000);
    }, UNDO_DELETE_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return <div role="status" className="undo-toast">
    <span className="min-w-0 truncate">Deleted {title}</span>
    <button type="button" className="subtle-button shrink-0 text-amber-200!" onClick={onUndo}>Undo</button>
  </div>;
}
