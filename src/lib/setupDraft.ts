import type { CharacterWorldFitAssessment, SetupAssistantChatMessage, SetupPromptKind } from "./geminiClient";
import type { CharacterSheetProposal, GameDifficulty } from "./dice";
import type { MeasurementKind, MeasurementSystem } from "./measurements";
import type { CharacterSetupProperties, WorldBrief } from "./types";

export type AssistantMessage = SetupAssistantChatMessage & {
  id: string;
  usedWebSearch?: boolean;
  draftChanged?: boolean;
  searchQuery?: string;
  sources?: { title: string; url: string }[];
};

export type SetupChats = Record<SetupPromptKind, AssistantMessage[]>;
export type SetupInputs = Record<SetupPromptKind, string>;
export type SetupGenderSource = "player" | "assistant";

export interface SetupDraftText {
  version: 1;
  step: 1 | 2 | 3 | 4 | 5;
  difficulty: GameDifficulty;
  sheet?: CharacterSheetProposal & { adjustments: string[] };
  sheetDifficulty?: GameDifficulty;
  sheetInputKey: string;
  world: string;
  briefState?: { brief: WorldBrief; seed: string };
  briefReplies: { instruction: string; reply: string }[];
  playingAs?: string;
  playingAsSeed: string;
  customDraft: string;
  customGender: string;
  customGenderSource?: SetupGenderSource;
  character: string;
  properties: CharacterSetupProperties;
  genderSource?: SetupGenderSource;
  measurementSystems: Record<MeasurementKind, MeasurementSystem>;
  measurementCanonicals: Record<MeasurementKind, number | undefined>;
  fitCheck?: { key: string; assessment: CharacterWorldFitAssessment | null };
  chats: SetupChats;
  inputs: SetupInputs;
  briefInstruction: string;
  sheetInstruction: string;
}

// Portraits are megabytes of data URLs, so they are stored apart from the text that changes on every keystroke.
export interface SetupDraftArt {
  briefPortraits: Record<string, string>;
  portrait?: string;
  lastAdopted?: { name: string; portrait?: string };
}

export interface SetupDraft {
  text: SetupDraftText;
  art: SetupDraftArt;
}

const storeName = "draft";
let queue: Promise<unknown> = Promise.resolve();
let epoch = 0;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("litednd-setup", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

function run<T>(mode: IDBTransactionMode, operate: (store: IDBObjectStore) => () => T): Promise<T> {
  const next = queue.then(async () => {
    const db = await openDb();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        transaction.onabort = () => reject(transaction.error ?? new Error("Setup draft transaction aborted"));
        const result = operate(transaction.objectStore(storeName));
        transaction.oncomplete = () => resolve(result());
      });
    } finally {
      db.close();
    }
  });
  queue = next.catch(() => undefined);
  return next;
}

export function setupDraftIsEmpty(text: SetupDraftText): boolean {
  return ![text.world, text.character, text.inputs.world, text.inputs.character, ...Object.values(text.properties)].some((value) => value?.trim())
    && !text.chats.world.length && !text.chats.character.length;
}

export interface SetupDraftWriter {
  saveText: (text: SetupDraftText) => Promise<void>;
  saveArt: (art: SetupDraftArt) => Promise<void>;
}

/** Writers opened before `clearSetupDraft` go quiet, so a closing setup screen cannot bring back a finished draft. */
export function openSetupDraftWriter(): SetupDraftWriter {
  const opened = epoch;
  const put = async (key: "text" | "art", value: SetupDraftText | SetupDraftArt | undefined) => {
    if (opened !== epoch) return;
    await run("readwrite", (store) => {
      if (opened === epoch) {
        if (value) store.put(value, key);
        else store.delete(key);
      }
      return () => undefined;
    });
  };
  return {
    saveText: (text) => put("text", setupDraftIsEmpty(text) ? undefined : text),
    saveArt: (art) => put("art", art),
  };
}

export async function clearSetupDraft(): Promise<void> {
  epoch += 1;
  await run("readwrite", (store) => {
    store.clear();
    return () => undefined;
  });
}

/** A request still running when the player left has no answer coming: its prompt goes back to the input. */
function returnUnansweredPrompts(text: SetupDraftText): SetupDraftText {
  const chats = { ...text.chats };
  const inputs = { ...text.inputs };
  for (const kind of ["world", "character"] as const) {
    const last = chats[kind].at(-1);
    if (last?.role !== "user") continue;
    chats[kind] = chats[kind].slice(0, -1);
    inputs[kind] = [last.text, inputs[kind].trim()].filter(Boolean).join("\n");
  }
  return { ...text, chats, inputs };
}

export async function loadSetupDraft(): Promise<SetupDraft | null> {
  if (typeof indexedDB === "undefined") return null;
  const saved = await run("readonly", (store) => {
    const text = store.get("text");
    const art = store.get("art");
    return () => ({ text: text.result as SetupDraftText | undefined, art: art.result as SetupDraftArt | undefined });
  });
  if (saved.text?.version !== 1) return null;
  const text = returnUnansweredPrompts(saved.text);
  // These steps show generated content; without it, go back to the step whose Next button generates it.
  if (text.step === 2 && !text.briefState) text.step = 1;
  if (text.step === 5 && !text.sheet) text.step = 4;
  return { text, art: saved.art ?? { briefPortraits: {} } };
}
