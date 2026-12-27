import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearSetupDraft, loadSetupDraft, openSetupDraftWriter, type SetupDraftText } from "./setupDraft";

const text = (overrides: Partial<SetupDraftText> = {}): SetupDraftText => ({
  version: 1, step: 1, difficulty: "normal", sheetInputKey: "", world: "A drowned city", briefReplies: [], playingAsSeed: "", customDraft: "", customGender: "",
  character: "", properties: {}, measurementSystems: { height: "metric", weight: "metric" }, measurementCanonicals: { height: undefined, weight: undefined },
  chats: { world: [], character: [] }, inputs: { world: "", character: "" }, briefInstruction: "", sheetInstruction: "", ...overrides,
});

describe("unfinished story draft", () => {
  beforeEach(() => vi.stubGlobal("indexedDB", new IDBFactory()));

  it("restores text and portraits", async () => {
    const writer = openSetupDraftWriter();
    await writer.saveArt({ briefPortraits: { Mara: "data:image/png;base64,AA" } });
    await writer.saveText(text({ step: 3 }));
    expect(await loadSetupDraft()).toMatchObject({ text: { step: 3, world: "A drowned city" }, art: { briefPortraits: { Mara: "data:image/png;base64,AA" } } });
  });

  it("persists the source of the custom character's gender", async () => {
    const writer = openSetupDraftWriter();
    await writer.saveText(text({
      properties: { gender: "Male" }, genderSource: "assistant",
      customGender: "Female", customGenderSource: "player",
    }));
    expect((await loadSetupDraft())?.text).toMatchObject({
      properties: { gender: "Male" }, genderSource: "assistant",
      customGender: "Female", customGenderSource: "player",
    });
  });

  it("keeps no draft when nothing was written", async () => {
    const writer = openSetupDraftWriter();
    await writer.saveText(text());
    await writer.saveText(text({ world: " " }));
    expect(await loadSetupDraft()).toBeNull();
  });

  it("does not let a closing setup screen bring back a finished draft", async () => {
    const closing = openSetupDraftWriter();
    await closing.saveText(text());
    const late = closing.saveText(text({ step: 5 }));
    await clearSetupDraft();
    await late;
    await closing.saveText(text());
    expect(await loadSetupDraft()).toBeNull();
    await openSetupDraftWriter().saveText(text({ world: "New world" }));
    expect((await loadSetupDraft())?.text.world).toBe("New world");
  });

  it("returns an unanswered prompt to the input", async () => {
    await openSetupDraftWriter().saveText(text({ world: "", chats: { world: [{ id: "1", role: "user", text: "Make it darker" }], character: [] } }));
    const draft = await loadSetupDraft();
    expect(draft?.text.chats.world).toEqual([]);
    expect(draft?.text.inputs.world).toBe("Make it darker");
  });

  it("steps back when the generated content of a step is missing", async () => {
    await openSetupDraftWriter().saveText(text({ step: 5 }));
    expect((await loadSetupDraft())?.text.step).toBe(4);
    await openSetupDraftWriter().saveText(text({ step: 2 }));
    expect((await loadSetupDraft())?.text.step).toBe(1);
  });
});
