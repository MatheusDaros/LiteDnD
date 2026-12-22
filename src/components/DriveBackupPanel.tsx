"use client";

import { Cloud, KeyRound, LoaderCircle, LogOut, RefreshCw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { advanceLocalApiKeyPastSynced, readLocalApiKeyForSync, resolveSyncedApiKey } from "@/lib/apiKeySync";
import { synchronizeDrive } from "@/lib/driveSync";
import { loadPlayerProfile, savePlayerProfile } from "@/lib/storage";
import { mergePlayerProfiles } from "@/lib/driveBackup";
import { ensureDriveSyncState, loadDriveSyncState, saveDriveSyncState, type DriveSyncState } from "@/lib/driveSyncState";
import type { GoogleDriveConnection } from "@/lib/googleDrive";
import { authorizeGoogleDriveVercel, disconnectGoogleDriveVercel } from "@/lib/vercelDriveAuth";
import type { GameSession } from "@/lib/types";

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function DriveBackupPanel({ readSessions, apiKey, disabled, onSynced, onApiKey, onSyncBusyChange, syncBlockReason }: {
  readSessions: () => Promise<GameSession[]>;
  apiKey: string;
  disabled: boolean;
  onSynced: (sessions: GameSession[]) => void;
  onApiKey: (apiKey: string | null, updatedAt: string) => void;
  onSyncBusyChange?: (busy: boolean) => void;
  syncBlockReason?: () => string | null;
}) {
  const [syncState, setSyncState] = useState<DriveSyncState | null>(() => loadDriveSyncState());
  const [connection, setConnection] = useState<GoogleDriveConnection | null>(null);
  const [busy, setBusy] = useState<"connecting" | "syncing" | "signingOut" | null>(null);
  const [message, setMessage] = useState("");
  const [warning, setWarning] = useState("");
  const [error, setError] = useState("");

  const working = disabled || busy !== null;

  function saveState(next: DriveSyncState) {
    saveDriveSyncState(next);
    setSyncState(next);
  }

  async function authorize(): Promise<GoogleDriveConnection> {
    if (connection && connection.expiresAt > Date.now()) return connection;
    const next = await authorizeGoogleDriveVercel();
    setConnection(next);
    return next;
  }

  async function runSync(state: DriveSyncState, auth: GoogleDriveConnection, prefix = "", retryLocalKeyChange = true) {
    const beforeKey = readLocalApiKeyForSync();
    const result = await synchronizeDrive(auth.accessToken, state, await readSessions(), { consent: state.apiKeySyncConsent, localKey: beforeKey });
    // reconcile against the latest local profile: narrators saved while sync was in flight
    // must survive — the merge is a union, so re-merging preserves both sides
    if (result.playerProfile) {
      const reconciled = mergePlayerProfiles(result.playerProfile, loadPlayerProfile());
      if (reconciled) savePlayerProfile(reconciled);
    }
    const apiKeySyncEnabled = result.backup.apiKeySyncConsent?.enabled === true;
    const next: DriveSyncState = {
      ...state,
      accountEmail: auth.email ?? state.accountEmail,
      tombstones: result.backup.tombstones,
      lastSyncAt: new Date().toISOString(),
    };
    if (result.backup.apiKeySyncConsent) next.apiKeySyncConsent = result.backup.apiKeySyncConsent;
    else delete next.apiKeySyncConsent;
    saveState(next);
    onSynced(result.sessions);

    let keyNote = "";
    let localKeyChangedDuringSync = false;
    const syncedKey = apiKeySyncEnabled ? result.backup.syncedApiKey : undefined;
    if (apiKeySyncEnabled) {
      const currentKey = readLocalApiKeyForSync();
      const resolution = resolveSyncedApiKey(beforeKey, currentKey, syncedKey);
      if (resolution === "local-changed") {
        advanceLocalApiKeyPastSynced(currentKey, syncedKey);
        if (retryLocalKeyChange) {
          await runSync(next, auth, prefix, false);
          return;
        }
      }

      localKeyChangedDuringSync = resolution === "local-changed" && retryLocalKeyChange === false;
      if (resolution === "local-changed") {
        keyNote = " API key changed during sync; sync again to finish reconciling it.";
      } else if (resolution === "apply-remote" && syncedKey) {
        onApiKey(syncedKey.value, syncedKey.updatedAt);
        if (syncedKey.value !== (beforeKey?.value ?? null)) {
          keyNote = syncedKey.value ? " API key restored in this browser." : " API key removal synced.";
        }
      } else if (resolution === "up-to-date") {
        keyNote = " API key sync is up to date.";
      }
    }

    const warnings = [
      apiKeySyncEnabled && result.hasLegacyKeyVault && !syncedKey?.value
        ? "This Drive backup still uses the older encrypted key format. Open LiteDnD on the device that created it and sync once, then this device can restore the plaintext key."
        : "",
      localKeyChangedDuringSync
        ? "The API key changed while Drive sync was running, so the browser key was not overwritten."
        : "",
    ].filter(Boolean).join(" ");
    setWarning(warnings);
    setMessage(`${prefix}Synced ${result.sessions.length} ${result.sessions.length === 1 ? "campaign" : "campaigns"} with Google Drive.${keyNote}`);
  }

  async function syncNow(stateOverride?: DriveSyncState) {
    if (busy) return;
    const blocked = syncBlockReason?.();
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy("syncing");
    onSyncBusyChange?.(true);
    setError("");
    setMessage("");
    setWarning("");
    try {
      const state = stateOverride ?? ensureDriveSyncState();
      const auth = await authorize();
      await runSync(state, auth);
    } catch (syncError) {
      setError(errorText(syncError, "Google Drive backup could not be synced."));
    } finally {
      setBusy(null);
      onSyncBusyChange?.(false);
    }
  }

  async function connect() {
    if (busy) return;
    const blocked = syncBlockReason?.();
    if (blocked) {
      setError(blocked);
      return;
    }
    setBusy("connecting");
    setError("");
    setMessage("");
    setWarning("");
    let signedIn = false;
    try {
      const auth = await authorize();
      const state = ensureDriveSyncState();
      signedIn = true;
      saveState({ ...state, accountEmail: auth.email ?? state.accountEmail });
      setBusy("syncing");
      onSyncBusyChange?.(true);
      await runSync(state, auth, auth.email ? `Signed in as ${auth.email}. ` : "Signed in with Google. ");
    } catch (connectError) {
      setError(errorText(connectError, signedIn ? "Signed in, but Google Drive backup could not be synced." : "Google sign-in could not be completed."));
    } finally {
      setBusy(null);
      onSyncBusyChange?.(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy("signingOut");
    setError("");
    setMessage("");
    setWarning("");
    try {
      await disconnectGoogleDriveVercel();
      setConnection(null);
      const current = ensureDriveSyncState();
      saveState({ ...current, accountEmail: undefined });
      setMessage("Google Drive disconnected on this device.");
    } catch (signOutError) {
      setError(errorText(signOutError, "Google Drive could not be disconnected."));
    } finally {
      setBusy(null);
    }
  }

  const account = connection?.email ?? syncState?.accountEmail;
  const apiKeySyncEnabled = syncState?.apiKeySyncConsent?.enabled === true;

  function changeApiKeySync(enabled: boolean) {
    const next = {
      ...ensureDriveSyncState(),
      apiKeySyncConsent: { enabled, updatedAt: new Date().toISOString() },
    };
    saveState(next);
    setError("");
    setWarning("");
    if (connection || account) {
      void syncNow(next);
      return;
    }
    setMessage(enabled
      ? "API key sync enabled. Sign in with Google to store or restore a key."
      : "API key sync is off. Existing Drive backup copies are not erased.");
  }

  return <section className="journal-card" aria-labelledby="drive-backup-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="drive-backup-title" className="flex items-center gap-2 text-sm font-semibold">
          <Cloud size={15} strokeWidth={1.8} className="accent" aria-hidden="true" /> Google Drive backup
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-stone-400">
          Sign in once with Google to sync campaigns through Drive’s hidden app-data area. Plaintext API key sync stays off until you explicitly enable it below.
        </p>
      </div>
      {account && <span className="max-w-full truncate rounded-full border border-emerald-700/60 px-2 py-0.5 text-xs text-emerald-200">{account}</span>}
    </div>

    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" className="button button-primary" disabled={working} onClick={() => void (account ? syncNow() : connect())}>
        {busy === "syncing" || busy === "connecting" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
        {busy === "connecting" ? "Signing in…" : busy === "syncing" ? "Syncing…" : account ? "Sync now" : "Sign in with Google"}
      </button>
      {account && <button type="button" className="button" disabled={working} onClick={() => void signOut()}>
        {busy === "signingOut" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" /> : <LogOut size={14} aria-hidden="true" />} Disconnect
      </button>}
    </div>

    {syncState?.lastSyncAt && <p className="mt-2 text-xs text-stone-400">Last synced <time dateTime={syncState.lastSyncAt}>{new Date(syncState.lastSyncAt).toLocaleString()}</time></p>}

    <div className="mt-4 border-t border-stone-800 pt-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <KeyRound size={14} className="accent" aria-hidden="true" /> Plaintext API key sync
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-stone-400">
            Off by default. Enable once; after sync, your other devices can restore the key after Google sign-in. Campaign sync works either way.
          </p>
        </div>
        <input type="checkbox" className="toggle-switch mt-0.5" checked={apiKeySyncEnabled} disabled={working}
          onChange={(event) => changeApiKeySync(event.target.checked)}
          aria-label="Plaintext API key sync" />
      </div>

      <div className="mt-2 flex gap-2 rounded-lg border border-amber-700/40 bg-amber-950/20 px-3 py-2 text-xs leading-relaxed text-amber-100/90">
        <TriangleAlert size={14} className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" />
        <p><span className="font-semibold text-amber-100">Plaintext warning:</span> if enabled, LiteDnD stores the key as readable plaintext in Drive’s hidden app-data area so your other devices can restore it after Google sign-in. Protect your Google account, rotate the key if access is exposed, and set usage or spending limits in Google AI Studio.</p>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-stone-400">
        {apiKeySyncEnabled
          ? apiKey.trim()
            ? "On. This browser's saved API key will be copied into the Drive backup when sync runs; a newer key from another device can replace it here."
            : "On. If Drive already has a synced key, signing in or running sync will restore it in this browser."
          : "Off. This browser will not copy your API key into Drive or restore a synced key. Turning sync off does not erase copies already stored in Drive; rotate the key to fully invalidate them."}
      </p>
    </div>

    <div aria-live="polite" className="mt-3 space-y-1">
      {message && <p className="text-xs text-emerald-300">{message}</p>}
      {warning && <p className="text-xs leading-relaxed text-amber-200">{warning}</p>}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  </section>;
}
