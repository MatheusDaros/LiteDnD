"use client";

import { Cloud, Eye, EyeOff, KeyRound, LoaderCircle, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { synchronizeDrive } from "@/lib/driveSync";
import { ensureDriveSyncState, loadDriveSyncState, saveDriveSyncState, type DriveSyncState } from "@/lib/driveSyncState";
import type { GoogleDriveConnection } from "@/lib/googleDrive";
import { authorizeGoogleDriveVercel, disconnectGoogleDriveVercel } from "@/lib/vercelDriveAuth";
import { createKeyVault, unlockKeyVault } from "@/lib/keyVault";
import type { GameSession } from "@/lib/types";

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function DriveBackupPanel({ readSessions, apiKey, disabled, onSynced, onApiKey, onSyncBusyChange, syncBlockReason }: {
  readSessions: () => GameSession[];
  apiKey: string;
  disabled: boolean;
  onSynced: (sessions: GameSession[]) => void;
  onApiKey: (apiKey: string) => void;
  onSyncBusyChange?: (busy: boolean) => void;
  syncBlockReason?: () => string | null;
}) {
  const [syncState, setSyncState] = useState<DriveSyncState | null>(() => loadDriveSyncState());
  const [connection, setConnection] = useState<GoogleDriveConnection | null>(null);
  const [busy, setBusy] = useState<"connecting" | "syncing" | "key" | "signingOut" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);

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

  async function runSync(state: DriveSyncState, auth: GoogleDriveConnection, prefix = "") {
    const result = await synchronizeDrive(auth.accessToken, state, readSessions());
    const next: DriveSyncState = {
      ...state,
      accountEmail: auth.email ?? state.accountEmail,
      tombstones: result.backup.tombstones,
      ...(result.backup.keyVault ? { keyVault: result.backup.keyVault } : {}),
      lastSyncAt: new Date().toISOString(),
    };
    saveState(next);
    onSynced(result.sessions);
    setMessage(`${prefix}Synced ${result.sessions.length} ${result.sessions.length === 1 ? "campaign" : "campaigns"} with Google Drive.`);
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

  function validNewPassword(): boolean {
    if (password.length < 8) {
      setError("Use at least 8 characters for the backup password.");
      return false;
    }
    if (password !== confirmPassword) {
      setError("The backup password confirmation does not match.");
      return false;
    }
    return true;
  }

  async function encryptCurrentKey() {
    if (busy) return;
    if (!apiKey.trim()) {
      setError("Save a Google AI Studio API key in Settings before encrypting it.");
      return;
    }
    if (!validNewPassword()) return;
    setBusy("key");
    setError("");
    setMessage("");
    try {
      const current = ensureDriveSyncState();
      const vault = await createKeyVault(apiKey.trim(), password);
      const next = { ...current, keyVault: vault };
      saveState(next);
      setPassword("");
      setConfirmPassword("");
      setMessage("API key encrypted locally. Sync now to store it in your hidden Drive app data.");
    } catch (keyError) {
      setError(errorText(keyError, "The API key could not be encrypted."));
    } finally {
      setBusy(null);
    }
  }

  async function restoreKey() {
    if (busy) return;
    const vault = ensureDriveSyncState().keyVault;
    if (!vault) {
      setError("No encrypted API key is saved yet.");
      return;
    }
    setBusy("key");
    setError("");
    setMessage("");
    try {
      const unlocked = await unlockKeyVault(vault, password);
      onApiKey(unlocked);
      setPassword("");
      setConfirmPassword("");
      setMessage("API key unlocked and saved in this browser.");
    } catch (keyError) {
      setError(errorText(keyError, "The backup password did not unlock this key."));
    } finally {
      setBusy(null);
    }
  }

  const vault = syncState?.keyVault;
  const account = connection?.email ?? syncState?.accountEmail;

  return <section className="journal-card" aria-labelledby="drive-backup-title">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id="drive-backup-title" className="flex items-center gap-2 text-sm font-semibold">
          <Cloud size={15} strokeWidth={1.8} className="accent" aria-hidden="true" /> Google Drive backup
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-stone-400">
          Sign in with Google to store hidden per-device backups in Drive app data. Syncing is manual after sign-in; when two devices disagree, the newest campaign wins.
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
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <KeyRound size={14} className="accent" aria-hidden="true" /> Encrypted API key sync
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-stone-400">
        Your backup password encrypts the key in this browser before upload. Google never receives the password or plaintext key. There is no password recovery.
      </p>
      <form onSubmit={(event) => {
        event.preventDefault();
        void encryptCurrentKey();
      }}>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="relative block">
            <span className="sr-only">Backup password</span>
            <input className="field w-full pr-10 text-xs" type={passwordVisible ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)}
              placeholder={vault ? "Backup password" : "New backup password"} autoComplete="new-password" disabled={working} />
            <button type="button" className="icon-button absolute right-1 top-1/2 size-7 -translate-y-1/2" aria-label={passwordVisible ? "Hide backup password" : "Reveal backup password"}
              onClick={() => setPasswordVisible((visible) => !visible)}>
              {passwordVisible ? <EyeOff size={13} aria-hidden="true" /> : <Eye size={13} aria-hidden="true" />}
            </button>
          </label>
          <label className="block">
            <span className="sr-only">Confirm backup password</span>
            <input className="field w-full text-xs" type={passwordVisible ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Confirm for encrypting" autoComplete="new-password" disabled={working} />
          </label>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {vault && <button type="button" className="button" disabled={working || !password} onClick={() => void restoreKey()}>
            {busy === "key" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />} Unlock Drive key
          </button>}
          <button type="submit" className="button" disabled={working || !apiKey.trim() || !password || !confirmPassword}>
            {busy === "key" ? <LoaderCircle className="motion-safe:animate-spin" size={14} aria-hidden="true" /> : <KeyRound size={14} aria-hidden="true" />}
            {vault ? "Replace encrypted key" : "Encrypt key for Drive"}
          </button>
        </div>
      </form>
      {vault && <p className="mt-2 text-xs text-stone-500">Encrypted key updated <time dateTime={vault.updatedAt}>{new Date(vault.updatedAt).toLocaleDateString()}</time>. Replacing it uses the current browser key and new password; the old encrypted copy cannot be recovered.</p>}
    </div>

    <div aria-live="polite" className="mt-3 space-y-1">
      {message && <p className="text-xs text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  </section>;
}
