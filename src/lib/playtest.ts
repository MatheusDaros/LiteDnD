/** The playtest site: Google calls go through our server, which holds the key and records them. litednd.com is built without this. */
export const PLAYTEST = process.env.NEXT_PUBLIC_PLAYTEST === "1";
export const PLAYTEST_KEY = "playtest";

let playSession: string | undefined;

/** One visit to the site, from page load to close. */
export function playSessionId(): string {
  return playSession ??= `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}-${crypto.randomUUID().slice(0, 8)}`;
}

export function playtestHttpOptions(): { baseUrl: string; headers: Record<string, string> } | undefined {
  return PLAYTEST ? { baseUrl: `${window.location.origin}/api/playtest/ai`, headers: { "x-play-session": playSessionId() } } : undefined;
}
