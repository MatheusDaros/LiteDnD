"use client";

import { ArrowUp, BookOpen, ChevronDown, Feather, ImagePlus, LoaderCircle, Settings } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  deleteSceneImages, loadActiveSessionId, loadApiKey, loadModelConfig, loadSessions,
  saveActiveSessionId, saveApiKey, saveModelConfig, saveSessions,
} from "@/lib/storage";
import { DEFAULT_MODEL_CONFIG, type ChatMessage, type GameSession } from "@/lib/types";
import { generateSceneImage } from "@/lib/geminiClient";
import { readPortraitUpload } from "./CharacterPortrait";
import { SettingsModal } from "./SettingsModal";
import { SetupFlow } from "./SetupFlow";
import { SideDrawer } from "./SideDrawer";
import { TurnDetails } from "./TurnDetails";
import { compressionProposal, confirmChapter, oocCompression, ownedImageIds, paintScene, runTurn, setCharacterPortrait, type SessionUpdate } from "./turnPipeline";
import { useStoredImage } from "./useStoredImage";

function readCampaigns() {
  try {
    const sessions = loadSessions();
    const savedId = loadActiveSessionId();
    return { sessions, activeId: sessions.find(({ id }) => id === savedId)?.id ?? null, unavailable: false };
  } catch {
    return { sessions: [], activeId: null, unavailable: true };
  }
}

function readSettings() {
  let apiKey = "";
  try {
    apiKey = loadApiKey() ?? "";
    return { apiKey, models: loadModelConfig(), unavailable: false };
  } catch {
    return { apiKey, models: { ...DEFAULT_MODEL_CONFIG }, unavailable: true };
  }
}

function Prose({ text }: { text: string }) {
  return <div className="narrative">{text.split(/\n[ \t]*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>;
}

function GmMessage({ message, painting, imageError, onPaint, locked }: {
  message: ChatMessage;
  painting: boolean;
  imageError?: string;
  onPaint: () => void;
  locked: boolean;
}) {
  const image = useStoredImage(message.sceneImageId);

  return (
    <article className={image ? "grid min-w-0 gap-y-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8" : "min-w-0"}>
      <div className="max-w-2xl"><Prose text={message.prose} /></div>
      <div className={image ? "min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1" : "mt-3"}>
        {image && <Image src={image} width={1280} height={720} unoptimized
          className="h-auto max-h-[32rem] w-full rounded-xl border border-stone-800 bg-stone-950/50 object-contain"
          alt="Illustration of the current scene" />}
        <div className={`flex flex-wrap items-start gap-x-4 gap-y-2 text-xs text-stone-400 ${image ? "mt-2" : ""}`}>
          <button className="subtle-button" type="button" onClick={onPaint} disabled={painting || locked}>
            {painting ? <LoaderCircle className="motion-safe:animate-spin" size={14} /> : <ImagePlus size={14} aria-hidden="true" />}
            {painting ? "Painting scene…" : image ? "Repaint" : "Paint"}
          </button>
          {message.scenePrompt && <details className="disclosure min-w-0">
            <summary>Visual prompt <ChevronDown size={13} aria-hidden="true" /></summary>
            <p className="mt-2 whitespace-pre-wrap">{message.scenePrompt}</p>
          </details>}
          {imageError && <span role="status" className="text-stone-300">{imageError}</span>}
        </div>
      </div>
      {message.gmTick && <div className={image ? "min-w-0 lg:col-start-1 lg:row-start-2" : "mt-4"}><TurnDetails tick={message.gmTick} /></div>}
    </article>
  );
}

export default function GameView() {
  const [campaigns, setCampaigns] = useState(readCampaigns);
  const [settings, setSettings] = useState(readSettings);
  const [showSettings, setShowSettings] = useState(false);
  const [showJournal, setShowJournal] = useState(false);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [operation, setOperation] = useState<"turn" | "chapter" | null>(null);
  const [stream, setStream] = useState<{ id: string; previousTurn: number; input: string; prose: string } | null>(null);
  const [painting, setPainting] = useState<Record<string, "pending" | "failed">>({});
  const campaignsRef = useRef(campaigns);
  const busy = useRef(false);
  const paintClaims = useRef(new Set<string>());
  const portraitClaims = useRef(new Set<string>());
  const thread = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);

  const session = campaigns.sessions.find(({ id }) => id === campaigns.activeId) ?? null;
  const latestGm = session?.activeMessages.findLast(({ role }) => role === "gm");
  const illustrated = session?.activeMessages.some(({ sceneImageId }) => Boolean(sceneImageId));
  const activeStream = stream?.id === session?.id && stream?.previousTurn === session?.turnCount ? stream : null;

  useEffect(() => {
    const element = thread.current;
    if (element && atBottom.current) element.scrollTop = element.scrollHeight;
  }, [activeStream?.prose, activeStream?.input, session?.activeMessages, session?.id]);

  function replaceSessions(sessions: GameSession[]) {
    saveSessions(sessions);
    const next = { ...campaignsRef.current, sessions };
    campaignsRef.current = next;
    setCampaigns(next);
  }

  function clearArchivedPaintStatuses(messages: ChatMessage[]) {
    setPainting((state) => {
      const next = { ...state };
      for (const { id } of messages) delete next[id];
      return next;
    });
  }

  function selectSession(id: string | null) {
    saveActiveSessionId(id);
    const next = { ...campaignsRef.current, activeId: id };
    campaignsRef.current = next;
    atBottom.current = true;
    setCampaigns(next);
    setInput("");
    setNotice("");
    setShowJournal(false);
  }

  function read(id: string) {
    return campaignsRef.current.sessions.find((saved) => saved.id === id) ?? null;
  }

  function update(id: string): SessionUpdate {
    return (transform) => {
      const current = read(id);
      if (!current) return null;
      const value = transform(current);
      if (!value) return null;
      const next = { ...value, updatedAt: new Date().toISOString() };
      replaceSessions(campaignsRef.current.sessions.map((saved) => saved.id === id ? next : saved));
      return next;
    };
  }

  function showError(message: string) {
    setNotice(message);
  }

  function changeSession(id: string | null) {
    if (busy.current) return;
    try {
      selectSession(id);
    } catch {
      setShowJournal(false);
      showError("The current campaign could not be changed in this browser.");
    }
  }

  function removeSession(id: string) {
    if (busy.current) return;
    const target = read(id);
    if (!target) return;
    setShowJournal(false);
    try {
      replaceSessions(campaignsRef.current.sessions.filter((saved) => saved.id !== id));
    } catch {
      showError("The campaign could not be deleted.");
      return;
    }
    clearArchivedPaintStatuses(target.activeMessages);
    if (campaignsRef.current.activeId === id) changeSession(null);
    void deleteSceneImages(ownedImageIds(target)).catch(() => {
      showError("The campaign was deleted, but this browser could not remove its saved images.");
    });
  }

  async function paint(context: GameSession, message: ChatMessage) {
    if (!settings.apiKey || paintClaims.current.has(message.id)) return;
    paintClaims.current.add(message.id);
    setPainting((state) => ({ ...state, [message.id]: "pending" }));
    let failed = false;
    try {
      await paintScene({
        session: context, message, apiKey: settings.apiKey, models: settings.models,
        read: () => read(context.id), update: update(context.id),
      });
    } catch {
      failed = true;
    } finally {
      paintClaims.current.delete(message.id);
      const stillActive = read(context.id)?.activeMessages.some(({ id }) => id === message.id);
      setPainting((state) => {
        const next = { ...state };
        if (failed && stillActive) next[message.id] = "failed";
        else delete next[message.id];
        return next;
      });
    }
  }

  async function savePortrait(characterId: string, file?: File) {
    const campaignId = campaignsRef.current.activeId;
    const character = campaignId ? read(campaignId)?.characterFacts.find(({ id }) => id === characterId) : undefined;
    if (!campaignId || !character || busy.current) throw new Error("This character is not available right now.");
    const anchor = character.visualAnchor?.trim();
    if (!file && !anchor) throw new Error("Add a visual anchor or upload a portrait instead.");
    if (!file && !settings.apiKey) throw new Error("Add a Google AI Studio key in Settings to generate a portrait.");
    const claim = JSON.stringify([campaignId, characterId]);
    if (portraitClaims.current.has(claim)) throw new Error("A portrait for this character is already being saved.");
    portraitClaims.current.add(claim);
    try {
      const saved = await setCharacterPortrait({
        read: () => read(campaignId), update: update(campaignId), characterId,
        load: () => file ? readPortraitUpload(file) : generateSceneImage({
          apiKey: settings.apiKey, model: settings.models.imageModel, referenceImages: [],
          primaryPrompt: "Make a single reference portrait, head and shoulders, in neutral light against a simple background. Show the visible features described below; do not add other subjects or text. Character details: " + JSON.stringify({ name: character.name, visualAnchor: anchor }),
        }).catch(() => { throw new Error("Portrait generation failed. Check your image model and API access, or upload a portrait."); }),
      });
      if (!saved) throw new Error("The character changed before the portrait could be saved.");
    } finally {
      portraitClaims.current.delete(claim);
    }
  }

  async function send(value: string, opening = false, id = campaignsRef.current.activeId) {
    const target = id ? read(id) : null;
    const action = value.trim();
    if (busy.current || !target || target.pendingCompression || (!opening && !action)) return;
    if (opening && target.turnCount !== 0) return;
    const localRequest = !opening && oocCompression.test(action);
    if (!localRequest && !settings.apiKey) {
      setShowSettings(true);
      return;
    }
    if (localRequest && target.activeMessages.length === 0) {
      showError("There are no turns in this chapter to compress yet.");
      return;
    }

    busy.current = true;
    setOperation("turn");
    setNotice("");
    setInput("");
    if (!localRequest) {
      atBottom.current = true;
      setStream({ id: target.id, previousTurn: target.turnCount, input: action, prose: "" });
    }
    try {
      const scene = await runTurn({
        session: target, input: action, opening, apiKey: settings.apiKey, models: settings.models,
        update: update(target.id),
        onProse: (prose) => setStream((current) => current ? { ...current, prose } : current),
        onFactsError: () => showError("Character facts could not be refreshed. Your story was saved."),
      });
      if (scene) void paint(scene.session, scene.message);
    } catch {
      const recorded = read(target.id)?.turnCount !== target.turnCount;
      if (!recorded && !localRequest) setInput(action);
      showError(localRequest
        ? "The chapter request could not be saved."
        : recorded
          ? "Your turn was saved, but its follow-up work could not finish."
          : "The story could not continue. Check your API key or model, then try again.");
    } finally {
      busy.current = false;
      setStream(null);
      setOperation(null);
    }
  }

  function begin(worldPrompt: string, characterPrompt: string) {
    if (busy.current || campaignsRef.current.unavailable) return;
    const now = new Date().toISOString();
    const next: GameSession = {
      id: crypto.randomUUID(), title: worldPrompt.split("\n")[0].slice(0, 70), worldPrompt, characterPrompt,
      createdAt: now, updatedAt: now, chapters: [], activeMessages: [], characterFacts: [],
      visualContinuityLedger: "", currentSceneLabel: "", pendingCompression: null,
      turnCount: 0, recentSceneImageIds: [],
    };
    try {
      replaceSessions([next, ...campaignsRef.current.sessions]);
      selectSession(next.id);
    } catch {
      showError("The campaign could not be saved or opened. Check your browser storage.");
      return;
    }
    void send("", true, next.id);
  }

  function setCompression(wanted: boolean) {
    if (busy.current || !session?.activeMessages.length) return;
    try {
      update(session.id)((current) => ({
        ...current, pendingCompression: wanted ? compressionProposal(current, "End Chapter requested") : null,
      }));
      setNotice("");
    } catch {
      showError("The chapter request could not be saved.");
    }
  }

  async function compress() {
    if (busy.current || !session?.pendingCompression) return;
    if (!settings.apiKey) {
      setShowSettings(true);
      return;
    }
    const id = session.id;
    busy.current = true;
    setOperation("chapter");
    setNotice("");
    try {
      await confirmChapter({ read: () => read(id), update: update(id), apiKey: settings.apiKey, models: settings.models });
      if (read(id)?.activeMessages.length === 0) clearArchivedPaintStatuses(session.activeMessages);
    } catch {
      showError("The chapter could not be compressed. Your original turns are still saved.");
    } finally {
      busy.current = false;
      setOperation(null);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(input);
  }

  function inputKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(input);
    }
  }

  const blocked = Boolean(operation || session?.pendingCompression);
  const chapter = (session?.chapters.length ?? 0) + 1;

  return (
    <div className="game-shell">
      <header className="top-bar">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="brand-mark"><Feather size={18} aria-hidden="true" /></span>
            <span className="font-serif text-xl font-semibold tracking-tight sm:text-2xl">LiteDnD</span>
            {session && <span className="chapter-badge max-[420px]:hidden">Chapter {chapter}</span>}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            {session && <button type="button" className="button" onClick={() => setCompression(true)}
              disabled={blocked || !session.activeMessages.length}>End Chapter</button>}
            <button type="button" className="button" onClick={() => setShowJournal(true)} aria-label="Open story journal">
              <BookOpen size={16} /><span className="hidden sm:inline">Journal</span>
            </button>
            <button type="button" className="button" onClick={() => setShowSettings(true)} aria-label="Settings">
              <Settings size={16} /><span className="hidden sm:inline">Settings</span>
            </button>
          </div>
        </div>
      </header>

      {campaigns.unavailable ? <main className="mx-auto max-w-2xl px-6 py-16" role="alert">
        Saved campaigns could not be read. Check this browser’s storage before starting another story.
      </main> : !session ? <>
        {notice && <p role="alert" className="mx-auto mt-5 px-5 text-sm text-rose-300">{notice}</p>}
        <SetupFlow hasKey={Boolean(settings.apiKey)} onSettings={() => setShowSettings(true)} onBegin={begin} />
      </> : <>
        <main ref={thread} className="story-thread" aria-label="Story" onScroll={(event) => {
          const el = event.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}>
          <div className={`mx-auto w-full max-w-3xl space-y-7 px-5 pb-10 pt-8 sm:px-9 ${illustrated ? "lg:max-w-[96rem]" : "sm:pt-12"}`}>
            <div className="max-w-2xl border-b border-stone-800 pb-4">
              <p className="eyebrow">Chapter {chapter}</p>
              <h1 className="mt-2 break-words font-serif text-3xl sm:text-4xl">{session.title}</h1>
            </div>
            {session.activeMessages.map((message) => message.role === "gm"
              ? <GmMessage key={message.id} message={message} painting={painting[message.id] === "pending"} locked={Boolean(operation)}
                  imageError={painting[message.id] === "failed" ? "Scene art unavailable. You can try painting again." : undefined}
                  onPaint={() => settings.apiKey ? void paint(session, message) : setShowSettings(true)} />
              : <div key={message.id} className="player-line max-w-2xl">
                  <p className="eyebrow">{message.role === "player" ? "You" : "Story note"}</p>
                  <p className="mt-2 whitespace-pre-wrap break-words">{message.prose}</p>
                </div>)}
            {activeStream && <>
              {activeStream.input && <div className="player-line max-w-2xl"><p className="eyebrow">You</p><p className="mt-2 whitespace-pre-wrap break-words">{activeStream.input}</p></div>}
              {activeStream.prose && <div className="max-w-2xl"><Prose text={activeStream.prose} /></div>}
              <p className="subtle-button" role="status"><LoaderCircle className="motion-safe:animate-spin" size={14} /> Writing…</p>
            </>}
            {!activeStream && session.turnCount === 0 && <button type="button" className="button button-primary" disabled={blocked} onClick={() => void send("", true)}>Begin Story</button>}
            {!activeStream && !session.activeMessages.length && session.turnCount > 0 && <p className="text-stone-400">The previous chapter is safe in your journal. What do you do next?</p>}
          </div>
        </main>

        <footer className="composer">
          <div className="mx-auto max-w-3xl px-5 pb-4 pt-3 sm:px-9">
            {notice && <p role="status" className="mb-3 text-sm text-rose-300">{notice}</p>}
            {session.pendingCompression && <section className="compression-banner mb-3" aria-label="Chapter compression">
              <p className="text-sm"><strong>{session.pendingCompression.reason}</strong> — Compress Chapter {chapter} into permanent memory?</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="button button-primary" disabled={Boolean(operation)} onClick={() => void compress()}>
                  {operation === "chapter" ? "Compressing…" : "Compress Chapter"}
                </button>
                <button type="button" className="button" disabled={Boolean(operation)} onClick={() => setCompression(false)}>Keep Playing</button>
              </div>
            </section>}
            {!activeStream && !session.pendingCompression && Boolean(latestGm?.vectors?.length) && <section className="mb-3" aria-label="Possible vectors">
              <p className="mb-1.5 text-xs font-medium text-stone-400">Suggested actions</p>
              <div className="flex max-h-[6.75rem] flex-wrap gap-1.5 overflow-y-auto">
                {latestGm?.vectors?.map((vector, index) => <button key={index} type="button" className="vector max-w-full rounded-full! px-3! py-1.5! text-xs! [overflow-wrap:anywhere] focus-visible:outline-offset-[-2px]!" disabled={blocked} onClick={() => void send(vector)}>{vector}</button>)}
              </div>
            </section>}
            <form onSubmit={submit} className="rounded-2xl border border-zinc-800 bg-zinc-900/90 transition focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
              <textarea className="block w-full resize-none bg-transparent px-4 pb-1 pt-3.5 leading-relaxed placeholder:text-stone-400 focus-visible:outline-none! disabled:opacity-60" rows={2} aria-label="Your action" aria-describedby="composer-shortcuts" placeholder="What do you do?"
                value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={inputKeyDown}
                disabled={blocked || session.turnCount === 0} />
              <div className="flex items-center justify-between gap-3 pb-2 pl-4 pr-2">
                <p id="composer-shortcuts" className="text-xs leading-snug text-stone-400">
                  Enter to send <span className="hidden min-[420px]:inline" aria-hidden="true">· </span>
                  <span className="block min-[420px]:inline">Shift+Enter for a new line</span>
                </p>
                <button type="submit" className="button button-primary shrink-0 rounded-xl!" disabled={blocked || session.turnCount === 0 || !input.trim()}>
                  <ArrowUp size={16} aria-hidden="true" /> Send
                </button>
              </div>
            </form>
          </div>
        </footer>
      </>}

      {showJournal && <SideDrawer session={session} sessions={campaigns.sessions} locked={Boolean(operation) || campaigns.unavailable}
        onClose={() => setShowJournal(false)} onSelect={changeSession} onNew={() => changeSession(null)} onDelete={removeSession} savePortrait={savePortrait} />}
      {showSettings && <SettingsModal apiKey={settings.apiKey} models={settings.models} onClose={() => setShowSettings(false)}
        onSave={(apiKey, models) => {
          saveModelConfig(models);
          saveApiKey(apiKey || null);
          setSettings({ apiKey, models, unavailable: false });
          setShowSettings(false);
        }} />}
      {settings.unavailable && !showSettings && <p role="status" className="px-5 pb-2 text-center text-xs text-stone-400">
        Saved settings could not be loaded. Open Settings to update them.
      </p>}
    </div>
  );
}
