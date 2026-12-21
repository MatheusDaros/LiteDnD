import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Cloud,
  Dices,
  Download,
  KeyRound,
  MessageSquare,
  Music,
  Sparkles,
  Volume2,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";

export const metadata: Metadata = {
  title: "LiteDnD — AI tabletop RPG",
  description: "Create a world in conversation, then play a text-first AI campaign with art, voices, music, and local-first saves.",
};

const features = [
  {
    icon: MessageSquare,
    title: "Worlds built in conversation",
    copy: "Describe the premise yourself or ask the setup assistant to reshape it. Referenced genres and lore can be grounded with web search.",
  },
  {
    icon: BookOpen,
    title: "A story that remembers",
    copy: "Chapters compress into durable campaign memory while characters, facts, and unresolved threads stay available to the narrator.",
  },
  {
    icon: Volume2,
    title: "Cinematic when you want it",
    copy: "Generate character portraits, scene art, narrator and character voices, and reusable musical themes for the world.",
  },
  {
    icon: KeyRound,
    title: "Bring your own key",
    copy: "Your Google AI Studio key stays in browser storage and is sent directly to Google for gameplay. No LiteDnD account is required.",
  },
  {
    icon: Cloud,
    title: "Optional Drive backup",
    copy: "Sync campaigns and, only after explicit opt-in, your API key through hidden Google Drive app data. Key sync is plaintext convenience sync, so protect your Google account and set usage limits.",
  },
  {
    icon: Download,
    title: "Portable and local-first",
    copy: "Campaigns keep working offline in the browser, can be exported as save files, and never depend on a central game database.",
  },
];

const steps = [
  ["01", "Add your key", "Paste a Google AI Studio key in Settings. LiteDnD validates it before saving."],
  ["02", "Shape the premise", "Chat with the setup assistant until the world and character feel right."],
  ["03", "Take the first action", "Type or dictate what you do; the world reacts in prose, sound, and images."],
] as const;

function HeroMockup() {
  return <div className="relative min-w-0" aria-label="LiteDnD campaign preview">
    <div aria-hidden="true" className="absolute -inset-5 rounded-[2rem] bg-amber-500/10 blur-2xl" />
    <div className="relative overflow-hidden rounded-2xl border border-stone-700/80 bg-[#1b1815] shadow-2xl shadow-black/50">
      <div className="flex items-center justify-between border-b border-stone-800 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-rose-400/70" />
          <span className="size-2.5 rounded-full bg-amber-300/70" />
          <span className="size-2.5 rounded-full bg-emerald-400/70" />
        </div>
        <span className="chapter-badge">Chapter 3</span>
      </div>

      <div className="grid sm:grid-cols-[1fr_12rem]">
        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <p className="eyebrow">The narrator</p>
            <div className="narrative mt-3 text-base leading-7">
              <p>Rain silvered the neon cables strung across the market. Behind the alchemist’s stall, <span className="text-amber-300 underline decoration-amber-400/40 underline-offset-4">Serah Vale</span> finally found the missing courier’s mark.</p>
              <p>“You shouldn’t have followed the signal,” the hooded broker whispered. “Now the city knows your name.”</p>
            </div>
          </div>
          <div className="player-line">
            <p className="eyebrow">You</p>
            <p className="mt-2 text-sm leading-6">I press the relic into the broker’s hand and demand the truth about the northern gate.</p>
          </div>
        </div>

        <aside className="relative min-h-52 overflow-hidden border-t border-stone-800 bg-[#171410] sm:border-l sm:border-t-0">
          <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(231,189,120,0.28),transparent_34%),linear-gradient(145deg,#181d22,#251b14_58%,#0f0d0b)]" />
          <div aria-hidden="true" className="absolute left-1/2 top-14 h-24 w-24 -translate-x-1/2 rounded-full border border-amber-200/20 bg-amber-200/10 blur-[1px]" />
          <div aria-hidden="true" className="absolute bottom-0 left-0 h-28 w-full bg-[linear-gradient(150deg,transparent_35%,#0d0c0b_36%),linear-gradient(30deg,#11100e_32%,transparent_33%)] opacity-90" />
          <div className="absolute inset-x-3 bottom-3 rounded-lg border border-white/10 bg-black/35 p-3 backdrop-blur-sm">
            <p className="flex items-center gap-2 text-xs font-medium text-amber-100"><Sparkles size={13} aria-hidden="true" /> Scene continuity</p>
            <p className="mt-1 text-[11px] leading-4 text-stone-300">Portrait references, visual facts, voices, and music follow the campaign.</p>
          </div>
        </aside>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-stone-800 px-4 py-3 text-xs text-stone-400">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-700 px-2.5 py-1"><Dices size={12} aria-hidden="true" /> reactive turns</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-700 px-2.5 py-1"><Music size={12} aria-hidden="true" /> world themes</span>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-700 px-2.5 py-1"><Volume2 size={12} aria-hidden="true" /> voiced dialogue</span>
      </div>
    </div>
  </div>;
}

export default function Home() {
  return <main className="relative isolate min-h-dvh overflow-hidden">
    <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgba(231,189,120,0.16),transparent_36rem),radial-gradient(ellipse_at_80%_30%,rgba(109,73,38,0.2),transparent_28rem)]" />
    <div aria-hidden="true" className="absolute left-1/2 top-0 -z-10 h-px w-[min(72rem,90vw)] -translate-x-1/2 bg-gradient-to-r from-transparent via-amber-200/35 to-transparent" />

    <nav className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
      <Link href="/" className="flex items-center gap-3 rounded-sm">
        <BrandMark />
        <span className="font-serif text-xl font-semibold tracking-tight">LiteDnD</span>
      </Link>
      <Link href="/play" className="button">
        Play now <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </nav>

    <section className="mx-auto grid w-full max-w-6xl gap-12 px-5 pb-16 pt-8 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:items-center lg:pb-24 lg:pt-14">
      <div className="min-w-0">
        <p className="eyebrow">AI-native tabletop roleplaying</p>
        <h1 className="mt-5 max-w-3xl font-serif text-4xl font-semibold leading-[1.05] tracking-tight text-stone-50 sm:text-6xl lg:text-7xl">
          Your next campaign begins with a sentence.
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-8 text-stone-300 sm:text-lg">
          LiteDnD turns a premise into a living text adventure. Shape the world and character through chat, then play with a narrator that remembers the story, voices its cast, paints its scenes, and keeps your campaign yours.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link href="/play" className="button button-primary px-4 py-3 text-sm">
            Start playing <ArrowRight size={15} aria-hidden="true" />
          </Link>
          <a href="#how-it-works" className="button px-4 py-3 text-sm">How it works</a>
        </div>
        <dl className="mt-8 grid max-w-2xl grid-cols-1 gap-3 text-sm text-stone-300 sm:grid-cols-3">
          <div className="border-l border-amber-200/25 pl-3"><dt className="font-semibold text-stone-100">No account</dt><dd className="mt-1 text-stone-400">open and play</dd></div>
          <div className="border-l border-amber-200/25 pl-3"><dt className="font-semibold text-stone-100">Local-first</dt><dd className="mt-1 text-stone-400">browser saves</dd></div>
          <div className="border-l border-amber-200/25 pl-3"><dt className="font-semibold text-stone-100">Your key</dt><dd className="mt-1 text-stone-400">direct to Google</dd></div>
        </dl>
      </div>
      <HeroMockup />
    </section>

    <section className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8" aria-labelledby="features-title">
      <div className="max-w-2xl">
        <p className="eyebrow">Why it feels different</p>
        <h2 id="features-title" className="mt-3 font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Simple to start, deep enough to continue.</h2>
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map(({ icon: Icon, title, copy }) => <article key={title} className="journal-card transition-colors hover:border-stone-600">
          <div className="flex size-10 items-center justify-center rounded-lg border border-amber-200/20 bg-amber-200/10 text-amber-200">
            <Icon size={18} aria-hidden="true" />
          </div>
          <h3 className="mt-4 font-semibold text-stone-100">{title}</h3>
          <p className="mt-2 text-sm leading-6 text-stone-400">{copy}</p>
        </article>)}
      </div>
    </section>

    <section id="how-it-works" className="mx-auto w-full max-w-6xl px-5 py-12 sm:px-8" aria-labelledby="how-title">
      <div className="grid gap-8 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
        <div>
          <p className="eyebrow">How it works</p>
          <h2 id="how-title" className="mt-3 font-serif text-3xl font-semibold tracking-tight sm:text-4xl">From blank page to first action in minutes.</h2>
          <p className="mt-4 text-sm leading-7 text-stone-400">No character sheet, world database, or server account. The complexity stays inside the story engine; the player experience stays conversational.</p>
        </div>
        <ol className="grid gap-3">
          {steps.map(([number, title, copy]) => <li key={number} className="journal-card flex gap-4">
            <span className="w-8 shrink-0 font-mono text-sm font-semibold text-amber-200">{number}</span>
            <div>
              <h3 className="font-semibold text-stone-100">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-stone-400">{copy}</p>
            </div>
          </li>)}
        </ol>
      </div>
    </section>

    <section className="mx-auto w-full max-w-6xl px-5 pb-16 pt-8 sm:px-8">
      <div className="relative overflow-hidden rounded-2xl border border-amber-200/20 bg-[#211a13] p-6 sm:p-10">
        <div aria-hidden="true" className="absolute -right-20 -top-20 size-56 rounded-full bg-amber-300/10 blur-3xl" />
        <div className="relative max-w-2xl">
          <p className="eyebrow">Begin the first chapter</p>
          <h2 className="mt-3 font-serif text-3xl font-semibold tracking-tight sm:text-4xl">Make a world only you could have made.</h2>
          <p className="mt-4 text-sm leading-7 text-stone-300">Start with a genre mashup, a favorite universe, a single character flaw, or one impossible place. The story grows from there.</p>
          <Link href="/play" className="button button-primary mt-7 px-4 py-3 text-sm">
            Enter LiteDnD <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>

    <footer className="border-t border-stone-800/80">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-stone-400 sm:px-8">
        <p>LiteDnD — local-first AI roleplaying</p>
        <nav className="flex flex-wrap gap-4" aria-label="Legal">
          <Link href="/privacy" className="hover:text-amber-200">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-amber-200">Terms of Service</Link>
        </nav>
      </div>
    </footer>
  </main>;
}
