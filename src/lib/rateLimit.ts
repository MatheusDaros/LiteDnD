const windowMs = 60_000;
const maxClients = 10_000;

// counts live in one server instance only; a limit across instances belongs in the hosting firewall
export function createRateLimiter(limit: number): (client: string) => boolean {
  const windows = new Map<string, { start: number; count: number }>();
  return (client) => {
    const now = Date.now();
    let current = windows.get(client);
    if (!current || now - current.start >= windowMs) {
      windows.delete(client);
      if (windows.size >= maxClients) windows.delete(windows.keys().next().value!);
      current = { start: now, count: 0 };
      windows.set(client, current);
    }
    current.count += 1;
    return current.count <= limit;
  };
}
