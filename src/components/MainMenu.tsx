"use client";

import { BookOpen, Pencil, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { stripStoryMarkup } from "@/lib/dialogue";
import type { SetupDraft } from "@/lib/setupDraft";
import type { GameSession } from "@/lib/types";
import { useStoredImage } from "./useStoredImage";
import { Embers } from "./Embers";
import { ImportSaveButton } from "./ImportSaveButton";
import { InstallAppButton } from "./PwaInstall";
import { RenameCampaignDialog } from "./RenameCampaignDialog";

const setupStepNames = ["World", "World details", "Character", "Difficulty", "Character sheet"];

function lastStoryLine(campaign: GameSession): string {
  const prose = campaign.activeMessages.findLast(({ role }) => role === "gm")?.prose ?? campaign.chapters.at(-1)?.summary ?? "";
  return stripStoryMarkup(prose.split(/\n+/).findLast((line) => line.trim()) ?? "");
}

function CampaignCover({ campaign }: { campaign: GameSession }) {
  const image = useStoredImage(campaign.activeMessages.findLast(({ sceneImageId }) => sceneImageId)?.sceneImageId ?? campaign.recentSceneImageIds.at(-1));
  if (!image) return null;
  // eslint-disable-next-line @next/next/no-img-element -- scene art is a local data URL
  return <img src={image} alt="" className="campaign-cover" />;
}

export function MainMenu({ sessions, locked, cloudBackup, apiKeyNeeded, onOpenSettings, setupDraft, onNew, onContinueSetup, onDiscardSetup, onResume, onDelete, onImport, onRename }: {
  sessions: GameSession[];
  locked: boolean;
  cloudBackup?: ReactNode;
  apiKeyNeeded?: boolean;
  onOpenSettings?: () => void;
  /** undefined while it is still being read */
  setupDraft: SetupDraft | null | undefined;
  onNew: () => void;
  onContinueSetup: () => void;
  onDiscardSetup: () => void;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
  onImport: (file: File) => Promise<void>;
  onRename: (id: string, title: string) => void;
}) {
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const campaigns = sessions.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const renaming = renameId ? campaigns.find(({ id }) => id === renameId) : undefined;

  return (
    <main className="mx-auto w-full max-w-5xl px-5 pb-14 pt-10 sm:px-9 sm:pt-16">
      <section className="menu-hero rounded-2xl border border-amber-200/15 px-5 py-8 sm:px-10 sm:py-12">
        <div className="menu-hero-art" aria-hidden="true" />
        <Embers />
        <p className="eyebrow"><BookOpen size={15} aria-hidden="true" /> Main Menu</p>
        <h1 className="mt-3 max-w-xl font-serif text-4xl leading-tight sm:text-6xl">A story of your own</h1>
        <p className="mt-3 max-w-lg text-sm leading-relaxed text-stone-300 sm:text-base">Begin in a world of your making, or return to one you’ve already set in motion.</p>
        <div className="mt-6 flex flex-wrap items-start gap-2">
          {campaigns.length > 0 && <button type="button" className="button button-primary max-w-full" disabled={locked} onClick={() => onResume(campaigns[0].id)}>
            <Play size={15} className="shrink-0" aria-hidden="true" /> <span className="truncate">Continue {campaigns[0].title}</span>
          </button>}
          <button type="button" className={campaigns.length || setupDraft ? "button" : "button button-primary"} disabled={locked || setupDraft === undefined} onClick={() => setupDraft ? setConfirmNew(true) : onNew()}><Plus size={16} aria-hidden="true" /> New Story</button>
          <ImportSaveButton disabled={locked} onImport={onImport} />
          <InstallAppButton />
        </div>
        {confirmNew && setupDraft && <div role="alert" className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-stone-700 bg-stone-950/60 px-3 py-2 text-sm text-stone-200">
          <p className="mr-1">Starting over deletes your unfinished story.</p>
          <button type="button" className="button text-rose-300" disabled={locked} onClick={onNew}>Start over</button>
          <button type="button" className="button" onClick={() => setConfirmNew(false)}>Cancel</button>
        </div>}
        {apiKeyNeeded && <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300/25 bg-amber-950/20 px-3 py-2 text-sm text-amber-100">
          <span>LiteDnD runs in this browser, but needs your Google AI Studio or OpenRouter key for narration.</span>
          {onOpenSettings && <button type="button" className="button border-amber-300/40! text-amber-200" onClick={onOpenSettings}>Add key</button>}
        </div>}
      </section>
      {setupDraft && <section className="journal-card mt-5 flex flex-wrap items-center justify-between gap-3" aria-labelledby="unfinished-story-title">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="unfinished-story-title" className="font-serif text-xl">Unfinished story</h2>
          <p className="mt-1 line-clamp-2 text-sm text-stone-300">{setupDraft.text.world.trim() || setupDraft.text.inputs.world.trim() || setupDraft.text.character.trim()}</p>
          <p className="mt-1 text-sm text-stone-400">Step {setupDraft.text.step} of 5 · {setupStepNames[setupDraft.text.step - 1]}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={campaigns.length ? "button" : "button button-primary"} disabled={locked} onClick={onContinueSetup}>Continue setup</button>
          <button type="button" className="button" disabled={locked} onClick={() => setConfirmDiscard(true)} hidden={confirmDiscard}>Discard</button>
          {confirmDiscard && <button type="button" className="button text-rose-300" disabled={locked} onClick={() => { setConfirmDiscard(false); onDiscardSetup(); }}>Delete draft</button>}
        </div>
      </section>}
      {cloudBackup}
      <section className="mt-8" aria-labelledby="saved-campaigns-title">
        <h2 id="saved-campaigns-title" className="font-serif text-2xl">Saved Campaigns</h2>
        <p className="mb-4 mt-1 text-sm text-stone-400">Stored in this browser. Export a save to keep a portable backup.</p>
        {campaigns.length === 0 ? <p className="journal-card text-sm text-stone-400">No saved campaigns yet. Start a story or import a save.</p>
          : <ul className="grid gap-3">
            {campaigns.map((campaign) => {
              const line = lastStoryLine(campaign);
              const updated = new Date(campaign.updatedAt);
              return <li key={campaign.id} className="journal-card campaign-card transition-colors hover:border-stone-600">
                <CampaignCover campaign={campaign} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="font-serif text-xl [overflow-wrap:anywhere]">{campaign.title}</h3>
                      <span className="chapter-badge">Chapter {campaign.chapters.length + 1}</span>
                    </div>
                    <p className="mt-1 text-sm text-stone-400">{campaign.turnCount} {campaign.turnCount === 1 ? "turn" : "turns"}
                      {!Number.isNaN(updated.valueOf()) && <> · Updated <time dateTime={updated.toISOString()}>{updated.toLocaleDateString(undefined, { dateStyle: "medium" })}</time></>}
                    </p>
                    {line && <p className="mt-2 line-clamp-2 font-serif text-[0.95rem] leading-relaxed text-stone-300">{line}</p>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" className="button" disabled={locked} onClick={() => onResume(campaign.id)} aria-label={`Resume ${campaign.title}`}>Resume</button>
                    <button type="button" className="icon-button text-stone-400" disabled={locked} onClick={() => setRenameId(campaign.id)} aria-label={`Rename ${campaign.title}`}><Pencil size={15} /></button>
                    <button type="button" className="icon-button text-stone-400" disabled={locked} onClick={() => setDeleteId(campaign.id)} aria-label={`Delete ${campaign.title}`}><Trash2 size={15} /></button>
                  </div>
                </div>
                {deleteId === campaign.id && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-800 pt-3">
                  <p className="mr-1 text-sm text-stone-300">Delete this campaign and its history?</p>
                  <button type="button" className="button text-rose-300" disabled={locked} onClick={() => { onDelete(campaign.id); setDeleteId(null); }}>Delete campaign</button>
                  <button type="button" className="button" onClick={() => setDeleteId(null)}>Cancel</button>
                </div>}
              </li>;
            })}
          </ul>}
      </section>
      {renaming && <RenameCampaignDialog
        title={renaming.title}
        onSave={(title) => onRename(renaming.id, title)}
        onClose={() => setRenameId(null)} />}
      <footer className="mt-10 border-t border-stone-800/80 pt-4 text-sm text-stone-500">
        <nav className="flex flex-wrap gap-4" aria-label="Legal">
          <Link href="/privacy" className="hover:text-amber-200">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-amber-200">Terms of Service</Link>
        </nav>
      </footer>
    </main>
  );
}
