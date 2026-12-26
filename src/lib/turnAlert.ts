const enabledKey = "litednd:turn-alerts";

export function turnAlertsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function turnAlertsEnabled(): boolean {
  return turnAlertsSupported() && Notification.permission === "granted" && window.localStorage.getItem(enabledKey) === "true";
}

/** Returns whether alerts are on afterwards; the browser may refuse permission. */
export async function setTurnAlerts(wanted: boolean): Promise<boolean> {
  if (!turnAlertsSupported()) return false;
  const granted = wanted && await Notification.requestPermission() === "granted";
  window.localStorage.setItem(enabledKey, String(granted));
  return granted;
}

export async function notifyTurnReady(title: string, body: string): Promise<void> {
  if (!turnAlertsEnabled()) return;
  const options = { body, icon: "/icon-192.png", tag: "litednd-turn" };
  // Android only allows notifications through a service worker.
  const registration = await navigator.serviceWorker?.getRegistration();
  if (registration?.active) await registration.showNotification(title, options);
  else new Notification(title, options);
}
