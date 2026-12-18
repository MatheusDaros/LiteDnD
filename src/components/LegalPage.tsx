import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { BrandMark } from "./BrandMark";

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-9">
    <h2 className="font-serif text-2xl font-semibold tracking-tight text-stone-100">{title}</h2>
    <div className="mt-3 space-y-4 text-sm leading-7 text-stone-300">{children}</div>
  </section>;
}

export function LegalPage({ eyebrow, title, updated, children }: {
  eyebrow: string;
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return <main className="relative isolate min-h-dvh overflow-hidden">
    <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top,rgba(231,189,120,0.14),transparent_34rem)]" />
    <nav className="mx-auto flex w-full max-w-4xl items-center justify-between px-5 py-5 sm:px-8">
      <Link href="/" className="flex items-center gap-3 rounded-sm">
        <BrandMark />
        <span className="font-serif text-xl font-semibold tracking-tight">LiteDnD</span>
      </Link>
      <Link href="/play" className="button">Play now <ArrowRight size={14} aria-hidden="true" /></Link>
    </nav>

    <article className="mx-auto w-full max-w-4xl px-5 pb-14 pt-8 sm:px-8">
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="mt-4 font-serif text-4xl font-semibold tracking-tight text-stone-50 sm:text-5xl">{title}</h1>
      <p className="mt-4 text-sm text-stone-400">Last updated: {updated}</p>
      <div className="mt-8 rounded-2xl border border-stone-800 bg-stone-950/35 p-5 sm:p-8">
        {children}
      </div>
    </article>

    <footer className="border-t border-stone-800/80">
      <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-stone-400 sm:px-8">
        <p>LiteDnD</p>
        <nav className="flex flex-wrap gap-4" aria-label="Legal">
          <Link href="/privacy" className="hover:text-amber-200">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-amber-200">Terms of Service</Link>
        </nav>
      </div>
    </footer>
  </main>;
}
