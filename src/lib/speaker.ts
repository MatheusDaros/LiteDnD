/** Reads who speaks a conversation line. Capitalized labels always count; other casing only when it names someone in the campaign. */
export function speakerOf(line: string, characters: readonly { name: string; isPlayer?: boolean }[]): { name: string; words: string; isPlayer?: boolean } | null {
  const [, label, colon, words] = line.match(/^\s*(\p{L}[\p{L}' .-]{0,39}?)\s*(:|$)\s*([\s\S]*)$/u) ?? [];
  if (!label) return null;
  const spoken = label.toLowerCase();
  const capitals = label.length > 1 && label === label.toUpperCase();
  if (spoken === "you" && capitals) {
    const player = characters.find(({ isPlayer }) => isPlayer);
    return colon ? { name: player?.name ?? "You", words, isPlayer: true } : null;
  }
  const known = characters.find(({ name }) => name.toLowerCase() === spoken)
    ?? characters.find(({ name }) => name.toLowerCase().split(/\s+/).includes(spoken));
  if (known && (capitals || colon)) return { name: known.name, words, ...(known.isPlayer ? { isPlayer: true } : {}) };
  return capitals && colon ? { name: spoken.replace(/(^|[\s-])\p{L}/gu, (letter) => letter.toUpperCase()), words } : null;
}
