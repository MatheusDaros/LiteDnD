"use client";

import { Upload } from "lucide-react";
import { useRef, useState } from "react";

export function ImportSaveButton({ onImport, disabled }: {
  onImport: (file: File) => Promise<void>;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button className="button" type="button" disabled={disabled || pending} onClick={() => input.current?.click()}>
        <Upload size={15} aria-hidden="true" /> {pending ? "Importing…" : "Import save"}
      </button>
      <input ref={input} className="hidden" type="file" accept=".json,application/json" aria-label="LiteDnD save file"
        onChange={async (event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!file) return;
          setPending(true);
          setError("");
          try {
            await onImport(file);
          } catch (failure) {
            const message = failure instanceof Error ? failure.message : "";
            setError(message.startsWith("Invalid LiteDnD save") ? message : "Could not restore this save in this browser.");
          } finally {
            setPending(false);
          }
        }} />
      {error && <p role="alert" className="mt-2 text-sm text-rose-300">{error}</p>}
    </div>
  );
}
