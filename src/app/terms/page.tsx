import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service — LiteDnD",
  description: "The terms for using LiteDnD, its AI-generated gameplay features, local-first saves, and optional Google Drive backup.",
};

export default function TermsOfService() {
  return <LegalPage eyebrow="Terms" title="Terms of Service" updated="December 21, 2026">
    <LegalSection title="Agreement">
      <p>These Terms govern your use of LiteDnD. By using LiteDnD, you agree to them. If you do not agree, do not use the service.</p>
    </LegalSection>

    <LegalSection title="What LiteDnD is">
      <p>LiteDnD is a text-first AI tabletop roleplaying application. It lets you create worlds and characters, conduct AI-generated campaigns, generate related media, store campaigns locally, export saves, and optionally back up campaigns to Google Drive.</p>
      <p>LiteDnD is local-first and does not require a LiteDnD account. Features may change, be interrupted, or be discontinued at any time.</p>
    </LegalSection>

    <LegalSection title="Your Google key, costs, and third-party terms">
      <p>You must provide your own Google AI Studio or OpenRouter API key for AI features. You are responsible for that key, for complying with the provider’s terms, and for all usage, quota, billing, content, and security consequences of requests made with it through LiteDnD.</p>
      <p>Google Drive backup, Google sign-in, Google generative AI APIs, Vercel hosting, and Vercel Connect are third-party services. Their terms and privacy policies apply in addition to these Terms. LiteDnD is not responsible for third-party service availability, model output, retention, errors, suspensions, quota limits, or pricing changes.</p>
    </LegalSection>

    <LegalSection title="Your content and generated output">
      <p>You retain whatever rights you have in the prompts, stories, characters, worlds, files, and other content you provide. LiteDnD does not claim ownership of your content or of AI-generated output.</p>
      <p>Ownership and permitted use of AI-generated output can depend on applicable law and the terms of the model provider. You are responsible for reviewing output before using, publishing, or relying on it.</p>
      <p>You represent that you have the rights needed to submit content to LiteDnD and third-party APIs, and that your use will not infringe another person’s rights.</p>
    </LegalSection>

    <LegalSection title="AI limitations">
      <p>AI-generated narration, facts, images, voices, transcription, music, and campaign memory can be wrong, inconsistent, offensive, incomplete, or unexpected. LiteDnD is entertainment software, not a source of professional, factual, medical, legal, financial, or safety advice. You are responsible for your decisions and interactions with generated content.</p>
    </LegalSection>

    <LegalSection title="Acceptable use">
      <p>You must not use LiteDnD to break the law; violate privacy or intellectual-property rights; generate or distribute malware, fraud, harassment, hate, exploitation, or abuse; attack or overload the service or third-party APIs; bypass security or access controls; misuse another person’s API key or account; or use the service in a way prohibited by Google or Vercel terms.</p>
    </LegalSection>

    <LegalSection title="Saves, backups, and synced keys">
      <p>You are responsible for keeping your own backups, protecting your browser data and Google account, and controlling access to Drive app data. If you explicitly enable plaintext API-key sync, your API key is stored as readable plaintext in that hidden app-data area so your other devices can restore it after Google sign-in. Set appropriate usage or spending limits for synced keys. Browser clearing, device loss, synchronization conflicts, provider failures, unauthorized account access, or software defects can cause data loss or key exposure.</p>
    </LegalSection>

    <LegalSection title="Privacy">
      <p>Your use of LiteDnD is also subject to the <Link href="/privacy" className="text-amber-200 underline decoration-amber-400/40 underline-offset-4">Privacy Policy</Link>, which explains local browser storage, Google API use, optional Drive backup, and third-party processing.</p>
    </LegalSection>

    <LegalSection title="Eligibility">
      <p>You may use LiteDnD only if you can form a binding agreement under applicable law. LiteDnD is not directed to children below the minimum age required for consent to online services in their jurisdiction.</p>
    </LegalSection>

    <LegalSection title="Disclaimers">
      <p>LiteDnD is provided “as is” and “as available,” without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, non-infringement, uninterrupted operation, accuracy, or preservation of data.</p>
    </LegalSection>

    <LegalSection title="Limitation of liability">
      <p>To the maximum extent permitted by law, LiteDnD and its maintainer are not liable for indirect, incidental, consequential, special, exemplary, or punitive damages; lost profits, data, goodwill, or opportunities; third-party service charges or failures; unauthorized use of your key or account; or AI-generated content. Where liability cannot be excluded, it is limited to the greatest extent permitted by applicable law.</p>
    </LegalSection>

    <LegalSection title="Changes, governing law, and contact">
      <p>These Terms may change as LiteDnD changes. Continued use after an updated version is published means you accept the updated Terms. Unless mandatory local law provides otherwise, these Terms are governed by the laws of Brazil, excluding conflict-of-law rules.</p>
      <p>Questions may be sent through <a className="text-amber-200 underline decoration-amber-400/40 underline-offset-4" href="https://github.com/MatheusDaros/LiteDnD/issues">github.com/MatheusDaros/LiteDnD/issues</a>.</p>
    </LegalSection>
  </LegalPage>;
}
