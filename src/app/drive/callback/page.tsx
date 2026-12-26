"use client";

import { useEffect, useState } from "react";
import { markDriveAuthorizationFinished } from "@/lib/driveAuthSignal";
import { confirmDriveAuthorization } from "@/lib/vercelDriveAuth";

export default function DriveCallbackPage() {
  const [status, setStatus] = useState<"confirming" | "confirmed" | "failed">("confirming");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let close: number | undefined;
    confirmDriveAuthorization(window.location.search).then(() => {
      if (!active) return;
      // the query holds a secret, so it is not left in browser history
      window.history.replaceState(window.history.state, "", window.location.pathname);
      setStatus("confirmed");
      markDriveAuthorizationFinished();
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage({ type: "litednd-drive-authorization-finished" }, window.location.origin);
      }
      close = window.setTimeout(() => window.close(), 400);
    }, (confirmError: unknown) => {
      if (!active) return;
      setError(confirmError instanceof Error ? confirmError.message : "Google Drive authorization could not be completed.");
      setStatus("failed");
    });
    return () => {
      active = false;
      window.clearTimeout(close);
    };
  }, []);

  return <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center font-serif">
    <h1 className="text-xl font-semibold">
      {status === "failed" ? "Google Drive was not connected" : status === "confirmed" ? "Google Drive authorization finished" : "Finishing Google Drive authorization…"}
    </h1>
    <p className="mt-3 text-sm text-stone-400" role={status === "failed" ? "alert" : undefined}>
      {status === "failed" ? error : "You can close this window and return to LiteDnD once it finishes."}
    </p>
  </main>;
}
