import type { Metadata } from "next";
import { GameRoute } from "@/components/GameRoute";

export const metadata: Metadata = {
  title: "Play LiteDnD",
  description: "Start or continue a text-first AI roleplaying campaign.",
};

export default function Play() {
  return <GameRoute />;
}
