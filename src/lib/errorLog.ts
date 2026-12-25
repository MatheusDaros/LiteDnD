// Client-side error ring buffer for feedback reports. Bounded, local-only,
// never transmitted anywhere except into a report the player explicitly copies.

export interface ErrorLogEntry {
  message: string;
  source?: string;
  createdAt: string;
}

const storageKey = "litednd:errorLog";
const cap = 50;

let installed = false;

function read(): ErrorLogEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is ErrorLogEntry =>
      typeof entry === "object" && entry !== null &&
      typeof (entry as ErrorLogEntry).message === "string" &&
      typeof (entry as ErrorLogEntry).createdAt === "string");
  } catch {
    return [];
  }
}

function write(entries: ErrorLogEntry[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(entries.slice(-cap)));
  } catch {
    // storage full or unavailable — the log is best-effort by design
  }
}

export function recordError(message: string, source?: string): void {
  const text = String(message).slice(0, 500);
  if (!text) return;
  const entries = read();
  entries.push({ message: text, source: source?.slice(0, 120), createdAt: new Date().toISOString() });
  write(entries);
}

export function recentErrors(limit = 15): ErrorLogEntry[] {
  return read().slice(-limit);
}

export function clearErrorLog(): void {
  write([]);
}

/** Install global handlers once. Captures window errors, unhandled rejections,
 *  and console.error output so feedback reports carry what actually broke. */
export function installErrorLog(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", (event) => {
    recordError(event.message || "unknown error", event.filename ? `${event.filename}:${event.lineno ?? 0}` : "window.onerror");
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
    recordError(`unhandled rejection: ${reason}`, "unhandledrejection");
  });
  const original = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const text = args.map((arg) => arg instanceof Error ? arg.message : typeof arg === "string" ? arg : "").filter(Boolean).join(" ");
      if (text) recordError(text, "console.error");
    } catch {
      // never let logging break the app
    }
    original(...args);
  };
}
