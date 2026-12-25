import type { GameSession } from "./types";
import { recentErrors } from "./errorLog";

function money(value: number | undefined): string {
  return value === undefined ? "?" : `$${value.toFixed(4)}`;
}

function excerpt(text: string, max = 240): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : clean.slice(0, max).trimEnd() + "…";
}

/** Build a self-contained markdown bug/feedback report. Everything in it is
 *  local session data the player chooses to share — no keys, no secrets. */
export function buildFeedbackReport(options: {
  feedback: string;
  session: GameSession | null;
  includeTranscript: boolean;
  userAgent: string;
}): string {
  const { feedback, session, includeTranscript, userAgent } = options;
  const lines: string[] = [];
  lines.push("## Feedback", "", feedback.trim() || "(no description given)", "");
  lines.push("## Environment", "");
  lines.push(`- time: ${new Date().toISOString()}`);
  lines.push(`- browser: ${excerpt(userAgent, 160)}`);
  if (session) {
    lines.push(`- campaign: ${session.title} (id ${session.id})`);
    lines.push(`- turn: ${session.turnCount}, chapters: ${session.chapters.length}, difficulty: ${session.difficulty}`);
    lines.push(`- world prompt: ${excerpt(session.worldPrompt, 160)}`);
    lines.push(`- character prompt: ${excerpt(session.characterPrompt, 160)}`);
  } else {
    lines.push("- no active campaign (feedback from menu/setup)");
  }
  lines.push("");

  const errors = recentErrors(15);
  lines.push("## Recent client errors", "");
  if (errors.length) {
    for (const entry of errors) {
      lines.push(`- ${entry.createdAt}${entry.source ? ` [${entry.source}]` : ""}: ${excerpt(entry.message, 200)}`);
    }
  } else {
    lines.push("- none recorded");
  }
  lines.push("");

  if (session) {
    const costs = (session.generationCosts ?? []).slice(-15);
    lines.push("## Recent generations", "");
    if (costs.length) {
      lines.push("| turn | kind | model | tokens in/out | cost | detail |");
      lines.push("|---|---|---|---|---|---|");
      for (const entry of costs) {
        lines.push(`| ${entry.turnNumber ?? "—"} | ${entry.kind} | ${entry.model} | ${entry.inputTokens}/${entry.outputTokens} | ${money(entry.costUsd)}${entry.costBasis === "unmetered" ? " (unmetered)" : ""} | ${excerpt(entry.detail ?? "", 80)} |`);
      }
    } else {
      lines.push("- none recorded yet");
    }
    lines.push("");

    if (includeTranscript && session.activeMessages.length) {
      lines.push("## Recent transcript excerpt", "");
      for (const message of session.activeMessages.slice(-8)) {
        // dialogue beats store the narrator's raw output (including the voiced YOU: line) in
        // rawText — falling back to it would attribute the player's own line to the GM. An
        // empty-prose dialogue beat means the NPCs stayed silent; say so instead.
        const text = message.dialogue && message.role === "gm"
          ? (message.prose.trim() ? message.prose : "(no NPC speech this beat)")
          : message.prose.trim() || message.rawText;
        lines.push(`**${message.role}** (turn ${message.turnNumber}): ${excerpt(text, 300)}`);
        lines.push("");
      }
    }
  }

  return lines.join("\n");
}

export const feedbackIssueUrl = "https://github.com/MatheusDaros/LiteDnD/issues/new";
