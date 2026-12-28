type ImageTask = {
  task: () => Promise<unknown>;
  signal?: AbortSignal;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  onAbort?: () => void;
};

const waiting: ImageTask[] = [];
let running = false;

function abortError(): Error {
  const error = new Error("The image request was aborted.");
  error.name = "AbortError";
  return error;
}

function runNext(): void {
  if (running) return;
  while (waiting.length) {
    const next = waiting.shift()!;
    if (next.signal?.aborted) {
      if (next.onAbort) next.signal.removeEventListener("abort", next.onAbort);
      next.reject(abortError());
      continue;
    }
    if (next.onAbort) next.signal?.removeEventListener("abort", next.onAbort);
    running = true;
    void Promise.resolve().then(next.task).then(next.resolve, next.reject).finally(() => {
      running = false;
      runNext();
    });
    return;
  }
}

export function enqueueImage<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const entry: ImageTask = { task, signal, resolve: (value) => resolve(value as T), reject };
    if (signal) {
      entry.onAbort = () => {
        const index = waiting.indexOf(entry);
        if (index < 0) return;
        waiting.splice(index, 1);
        signal.removeEventListener("abort", entry.onAbort!);
        reject(abortError());
      };
      signal.addEventListener("abort", entry.onAbort, { once: true });
    }
    waiting.push(entry);
    runNext();
  });
}
