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

const requestCharacters = 3_500_000;

/** Vercel rejects requests over 4.5 MB, which calls straight to Google never meet, so a large set of reference images is shrunk to fit. */
export async function playtestReferences(images: readonly string[]): Promise<readonly string[]> {
  if (!PLAYTEST || images.reduce((sum, image) => sum + image.length, 0) <= requestCharacters) return images;
  return Promise.all(images.map(async (image) => {
    const bitmap = await createImageBitmap(await (await fetch(image)).blob());
    try {
      const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare the reference images.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.8);
    } finally {
      bitmap.close();
    }
  }));
}
