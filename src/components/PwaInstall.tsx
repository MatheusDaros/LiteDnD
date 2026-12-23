"use client";

import { Download, Share } from "lucide-react";
import { useEffect, useState } from "react";

type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISSED_KEY = "litednd.installDismissed";

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && "ontouchend" in document);
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

// app-wide install state: beforeinstallprompt fires exactly once per browser
// context — often on the landing page, before any menu exists — so the capture
// must live in the component every page shares. The button reads this store
// whenever it mounts.
let deferredPromptStore: BeforeInstallPromptEvent | null = null;
let appInstalledStore = false;
const storeListeners = new Set<() => void>();
function notifyStore() {
  for (const listener of storeListeners) listener();
}
function subscribeStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
}

// Registers the pass-through service worker and owns the global install events.
export function PwaServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onPrompt = (event: Event) => {
      event.preventDefault();
      deferredPromptStore = event as BeforeInstallPromptEvent;
      notifyStore();
    };
    const onInstalled = () => {
      appInstalledStore = true;
      deferredPromptStore = null;
      notifyStore();
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  return null;
}

// Install entry point. Three honest states: the browser offers a native prompt
// (Android Chrome, desktop Chromium), the platform needs manual steps (iOS
// Safari never fires beforeinstallprompt), or the app is already installed /
// the browser declined and the button disappears entirely.
export function InstallAppButton() {
  const [, forceRender] = useState(0);
  const [ios, setIos] = useState(false);
  const [installed, setInstalled] = useState(true); // hidden until proven otherwise — no flash
  const [dismissed, setDismissed] = useState(true);
  const [showIosHelp, setShowIosHelp] = useState(false);

  useEffect(() => {
    setInstalled(isStandalone() || appInstalledStore);
    setDismissed(localStorage.getItem(DISMISSED_KEY) === "1");
    setIos(isIos());
    return subscribeStore(() => {
      if (appInstalledStore) setInstalled(true);
      forceRender((n) => n + 1);
    });
  }, []);

  const deferredPrompt = deferredPromptStore;

  if (installed || dismissed) return null;
  if (!deferredPrompt && !ios) return null;

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    deferredPromptStore = null;
    notifyStore();
    if (outcome === "dismissed") {
      localStorage.setItem(DISMISSED_KEY, "1");
      setDismissed(true);
    }
  };

  if (ios && !deferredPrompt) {
    return <span className="relative">
      <button type="button" className="button" onClick={() => setShowIosHelp((open) => !open)} aria-expanded={showIosHelp}>
        <Share size={16} aria-hidden="true" /> Install app
      </button>
      {showIosHelp && <span className="journal-card absolute left-0 top-full z-20 mt-2 block w-64 text-sm text-stone-300">
        Tap the <strong className="text-stone-100">Share</strong> button in Safari, then <strong className="text-stone-100">Add to Home Screen</strong>. LiteDnD then opens full-screen like any app.
      </span>}
    </span>;
  }

  return <button type="button" className="button" onClick={install}>
    <Download size={16} aria-hidden="true" /> Install app
  </button>;
}
