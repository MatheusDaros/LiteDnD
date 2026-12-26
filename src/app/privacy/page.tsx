import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Privacy Policy — LiteDnD",
  description: "How LiteDnD handles browser storage, Google AI Studio keys, campaign data, and optional Google Drive backups.",
};

export default function PrivacyPolicy() {
  return <LegalPage eyebrow="Privacy" title="Privacy Policy" updated="December 26, 2026">
    <LegalSection title="The short version">
      <p>LiteDnD is local-first. Campaigns, settings, generated assets, and your Google AI Studio or CoArena key are stored in your browser, not in a LiteDnD account database. Gameplay content is sent to Google so Google’s models can generate story, images, speech, transcription, and music. If you choose CoArena in Settings, story text goes to CoArena instead, which passes it to AI models from Google or other providers. CoArena stores what is sent and the replies, may include them in datasets it licenses to others, and does not let you withdraw them. Google Drive backup is optional and stores backups in the hidden app-data area of your own Drive.</p>
    </LegalSection>

    <LegalSection title="Information stored in your browser">
      <p>Depending on how you use LiteDnD, your browser may store:</p>
      <ul className="list-disc space-y-2 pl-5">
        <li>your Google AI Studio and CoArena API keys and model preferences;</li>
        <li>world prompts, character descriptions, campaign messages, chapter summaries, character facts, narration preferences, and GM chat content;</li>
        <li>generated portraits, scene images, audio assets, music themes, and references to those assets;</li>
        <li>a random backup device identifier, deletion tombstones, API-key update time, API-key sync opt-in preference, last-sync time, and optional Google account email.</li>
      </ul>
      <p>This information stays in localStorage or IndexedDB unless you export it or enable Google Drive backup.</p>
    </LegalSection>

    <LegalSection title="Information sent to Google for gameplay">
      <p>When you use AI features, relevant prompts and campaign context are sent directly from your browser to Google’s generative AI APIs using the key you provide. Depending on the feature, that can include world and character text, story history, selected facts, visual descriptions, audio for transcription, or instructions for image, speech, and music generation.</p>
      <p>Google’s handling of that information is governed by your agreements with Google and Google’s own privacy policy and API terms. LiteDnD does not control Google’s model behavior, retention, or billing.</p>
    </LegalSection>

    <LegalSection title="Optional Google Drive backup">
      <p>If you connect Google Drive, LiteDnD uses Google sign-in through Vercel Connect. The requested access is limited to basic Google identity information and the hidden app-data folder used by this application. Backups may contain campaign content, settings metadata, and deletion tombstones. The API-key sync preference stays on each device. They contain your Google AI Studio key only after you explicitly enable plaintext API-key sync.</p>
      <p>API-key sync is a convenience feature: the key is stored as readable plaintext in the hidden app-data area so your other devices can restore it, after you confirm, following Google sign-in. It is not encrypted by LiteDnD. Protect your Google account and Drive app data, rotate the key if access is exposed, and configure usage or spending limits in Google AI Studio.</p>
      <p>Google access tokens are returned to your browser for the backup operation and are not written into campaign storage. Random secrets are stored in first-party cookies so Vercel Connect can recognize the authorization session and so a finished sign-in can be matched to the browser that started it. Your network address is counted briefly in server memory to limit abuse. Vercel Connect may retain the Google grant needed to refresh that authorization until you disconnect.</p>
    </LegalSection>

    <LegalSection title="What LiteDnD does not intentionally collect">
      <p>LiteDnD does not require an account and is not designed to maintain a central database of your campaigns, prompts, API keys, or generated media. Vercel, as the hosting provider, may still process ordinary technical logs such as IP addresses, timestamps, browser information, and request metadata needed to operate and secure the service.</p>
    </LegalSection>

    <LegalSection title="Cookies and browser storage">
      <p>LiteDnD uses browser storage for gameplay and settings. When Google Drive authorization is used, first-party cookies store random opaque secrets. Google and Vercel may set or use their own cookies during sign-in, authorization, hosting, security, and abuse prevention.</p>
    </LegalSection>

    <LegalSection title="Your choices and deletion">
      <p>You can remove local campaigns and settings through the app or by clearing this browser’s site data. You can export campaign save files before deleting them. You can disconnect Google Drive in the app, revoke access in your Google account, and delete LiteDnD backup files from Drive app data. Deleting browser data does not automatically delete backups already stored in Drive; delete or overwrite those backups separately.</p>
    </LegalSection>

    <LegalSection title="Third-party services">
      <p>LiteDnD depends on Google AI Studio and Google generative AI APIs, CoArena if you choose it, optional Google Drive sign-in and storage, and Vercel hosting and Vercel Connect. Those providers process information under their own privacy policies and terms.</p>
    </LegalSection>

    <LegalSection title="Security">
      <p>LiteDnD is designed to minimize server-side retention, but explicitly enabled Drive key sync intentionally stores the API key as readable plaintext in your own Drive app-data area. No method of storage or transmission is completely secure. Keep your browser, devices, API keys, and Google account protected, and limit key usage where Google supports doing so.</p>
    </LegalSection>

    <LegalSection title="International processing">
      <p>Google and Vercel may process information in countries other than yours. Their data-transfer commitments are described in their own privacy documentation.</p>
    </LegalSection>

    <LegalSection title="Changes and contact">
      <p>This policy may change as LiteDnD changes. The current version is the one published at this route with its updated date. For privacy questions or requests, open an issue at <a className="text-amber-200 underline decoration-amber-400/40 underline-offset-4" href="https://github.com/MatheusDaros/LiteDnD/issues">github.com/MatheusDaros/LiteDnD/issues</a>.</p>
    </LegalSection>
  </LegalPage>;
}
