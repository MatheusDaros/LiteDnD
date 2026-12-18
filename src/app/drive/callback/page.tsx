"use client";

import { useEffect } from "react";
import { markDriveAuthorizationFinished } from "@/lib/driveAuthSignal";

export default function DriveCallbackPage() {
  useEffect(() => {
    markDriveAuthorizationFinished();
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({ type: "litednd-drive-authorization-finished" }, window.location.origin);
    }
    const close = window.setTimeout(() => window.close(), 400);
    return () => window.clearTimeout(close);
  }, []);

  return <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center font-serif">
    <h1 className="text-xl font-semibold">Google Drive authorization finished</h1>
    <p className="mt-3 text-sm text-stone-400">You can close this window and return to LiteDnD.</p>
  </main>;
}
