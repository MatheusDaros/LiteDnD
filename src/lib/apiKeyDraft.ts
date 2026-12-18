export function resolveSavedApiKey(draft: string, current: string, edited: boolean): string {
  return edited ? draft.trim() : current.trim();
}
