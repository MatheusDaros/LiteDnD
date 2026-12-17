"use client";

import dynamic from "next/dynamic";

const GameView = dynamic(() => import("@/components/GameView"), {
  ssr: false,
  loading: () => <main className="mx-auto max-w-3xl px-5 py-12 font-serif text-3xl">LiteDnD</main>,
});

export default function Home() {
  return <GameView />;
}
