---
name: litednd-playtest-review
description: "Use when asked to inspect, review or learn from LiteDnD dev playtests, such as 'inspect the last dev playtests and come up with fixes and improvements', or to look up what happened in one recorded visit."
---

# Reviewing recorded playtests

The playtest site (litednd-playtest.vercel.app, behind Vercel login) runs `main` with `NEXT_PUBLIC_PLAYTEST=1`. It records every visit to a private Google bucket: clicks, typing, scrolls, a DOM replay, saves, errors, flags, and every AI prompt and reply with its time and cost.

## Get the recordings

The scripts need `PLAYTEST_GOOGLE_SERVICE_ACCOUNT`. Bind it for the command only, from the org secret `GDRIVE_BACKUP_SERVICE_ACCOUNT_JSON`. Never write it to a file.

- `npm run playtest -- list`: visits, newest first.
- `npm run playtest -- review 3`: the last 3 visits that made AI calls. A visit id works too.

Each visit gets a folder under `eval-results/playtests/` (ignored by git):

- `timeline.md`: flags, errors, AI times and cost, then everything in order. Times are UTC.
- `ai/*.json`: the full prompt and reply behind each AI line.
- `heatmap-<screen>-<phone|desktop>.svg`: clicks and scroll reach. Red clicks landed on nothing clickable.
- `replay.html?at=<ms>`: the screen at that moment. Flags print their own link. Pictures are left out.
- `save-<campaign>.json`: the last recorded save, for checking the story against inventory and memory.

`sessions/<visit>/visitor.json` in the bucket names who was signed in. `protection-bypass-automation` is a test run by an agent, not the player.

## Review

1. Read the flags first. They are the player's own words. Open the replay and the AI calls around each one.
2. Read the story turns in full. Look for contradictions with the save, dropped player intent, unfair odds, repetition, and turns that lead nowhere.
3. Look for friction nobody flagged: long waits, retyped or cancelled actions, repeated clicks, red clicks, rewrites, a visit that stops right after a failure.
4. Trace each problem to its cause in the prompt, the reply or the code. Reproduce it before calling it a bug.
5. Report confirmed bugs apart from suggestions, ranked by effect on play. Give the turn and the quote for each.

Read `litednd-game-purpose` before proposing fixes, and test prompt changes on live Gemini.
