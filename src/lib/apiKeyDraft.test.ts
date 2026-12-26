import { describe, expect, it } from "vitest";
import { reconcileApiKeyDraft, resolveSavedApiKey } from "./apiKeyDraft";

const save = (draft: ReturnType<typeof reconcileApiKeyDraft>, saved: string) => resolveSavedApiKey(draft.value, saved, draft.edited);

describe("API key draft", () => {
  const unsaved = { saved: "old-key", value: "half-typed", edited: true };

  it("keeps an unsaved edit while the saved key is unchanged", () => {
    expect(save(reconcileApiKeyDraft(unsaved, "old-key"), "old-key")).toBe("half-typed");
  });

  it.each(["drive-key", ""])("drops an unsaved edit once the saved key becomes %j", (next) => {
    const draft = reconcileApiKeyDraft(unsaved, next);
    expect(draft).toEqual({ saved: next, value: next, edited: false });
    expect(save(draft, next)).toBe(next);
  });
});
