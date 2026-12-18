export function createSharedStore<T>(readInitial: () => T) {
  let initialized = false;
  let value: T;
  const listeners = new Set<() => void>();

  return {
    read(): T {
      if (!initialized) {
        value = readInitial();
        initialized = true;
      }
      return value;
    },
    write(next: T): void {
      if (initialized && Object.is(value, next)) return;
      value = next;
      initialized = true;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
