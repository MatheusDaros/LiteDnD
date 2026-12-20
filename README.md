# LiteDnD

LiteDnD is a text-first RPG powered by Google AI Studio. Describe your world and character yourself or iterate on them in a setup chat; the assistant edits the draft directly and uses Google Search only for outside references. Campaign history and confirmed chapter summaries stay in this browser; there’s no character sheet or world database.

## Run locally

Use Node.js 24:

```sh
npm install && npm run dev
```

Open [localhost:3000/play](http://localhost:3000/play), go to **Settings**, and paste your [Google AI Studio API key](https://aistudio.google.com/apikey). The landing page lives at `/`; the playable app lives at `/play`. LiteDnD stores the key in browser localStorage and sends it directly to Google for gameplay. Scene painting with Nano Banana 3 requires a paid-tier key; text play does not depend on painting.

| Role | Default model |
| --- | --- |
| Narration | `gemini-helium` |
| Mechanics and chapter compression | `gemini-helium` |
| Turn decisions | `gemini-decision-2` |
| Scene images | `gemini-nano-banana-3` |

The model IDs are editable in **Settings**, which also offers Cheapest, Standard, and Quality presets for the model and automatic-generation balance. To verify a change, run `npm test && npm run typecheck && npm run lint && npm run build`. The live model matrix harness is available with `npm run eval:models -- <phase>`; it writes JSONL results under the ignored `eval-results/` directory and requires `GEMINI_API_KEY`.

## Google Drive backup

Cloud backup is optional and local-first. The Vercel deployment uses a Vercel Connect Google connector, so players do not paste OAuth client IDs. The Google Cloud OAuth client must have the Drive API enabled and `https://connect.vercel.com/callback` registered as an authorized redirect URI. LiteDnD keeps only an anonymous HttpOnly browser subject cookie; Vercel Connect holds the Google grant and the app route returns short-lived Drive tokens when needed. For another Vercel project, create and attach a Google connector, then set `VERCEL_CONNECT_GOOGLE_CONNECTOR` to its UID.

Sync uses hidden per-device files in the Drive application-data folder and runs when signing in or pressing **Sync now**. Campaigns and the Google AI Studio key are stored in plaintext in the user's own Drive so signing in on another device can restore them automatically. This is a convenience tradeoff: protect the Google account and hidden app data, rotate exposed keys, and configure usage or spending limits in Google AI Studio.
