export interface ApiKeyDraft {
  saved: string;
  value: string;
  edited: boolean;
}

// an edit only applies to the saved key it was typed over: once that key is replaced, the edit is stale
export function reconcileApiKeyDraft(draft: ApiKeyDraft, saved: string): ApiKeyDraft {
  return draft.saved === saved ? draft : { saved, value: saved, edited: false };
}

export function resolveSavedApiKey(draft: string, current: string, edited: boolean): string {
  return edited ? draft.trim() : current.trim();
}
