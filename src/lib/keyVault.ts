const vaultFormat = "litednd-key-vault";
const iterations = 310_000;
const passkeyInfo = "LiteDnD passkey API key vault v1";

export interface VaultCipher {
  algorithm: "AES-GCM";
  iv: string;
  data: string;
}

export interface PasskeyKeyVault {
  credentialId: string;
  prfSalt: string;
  secretUpdatedAt: string;
  cipher: VaultCipher;
  createdAt: string;
  updatedAt: string;
}

export interface KeyVault {
  format: typeof vaultFormat;
  version: 1;
  kdf: {
    algorithm: "PBKDF2";
    hash: "SHA-256";
    iterations: number;
    salt: string;
  };
  cipher: VaultCipher;
  passkey?: PasskeyKeyVault;
  passkeyRemovedAt?: string;
  secretUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PasskeyUnlockMaterial {
  credentialId: string;
  prfSalt: string;
  prfOutput: Uint8Array;
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const base64 = /^[a-z0-9+/]+={0,2}$/i;
const base64url = /^[a-z0-9_-]+={0,2}$/i;

function validCipher(value: unknown): value is VaultCipher {
  return record(value) && value.algorithm === "AES-GCM" &&
    text(value.iv) && base64.test(value.iv) && text(value.data) && base64.test(value.data);
}

function validPasskeyVault(value: unknown): value is PasskeyKeyVault {
  return record(value) && text(value.credentialId) && value.credentialId.length <= 1364 && base64url.test(value.credentialId) &&
    text(value.prfSalt) && value.prfSalt.length >= 43 && value.prfSalt.length <= 44 && base64url.test(value.prfSalt) &&
    text(value.secretUpdatedAt) && validCipher(value.cipher) && text(value.createdAt) && text(value.updatedAt);
}

export function isKeyVault(value: unknown): value is KeyVault {
  if (!record(value) || !record(value.kdf) || !validCipher(value.cipher)) return false;
  const rounds = value.kdf.iterations;
  return value.format === vaultFormat && value.version === 1 &&
    value.kdf.algorithm === "PBKDF2" && value.kdf.hash === "SHA-256" &&
    typeof rounds === "number" && Number.isSafeInteger(rounds) && rounds > 0 &&
    text(value.kdf.salt) && base64.test(value.kdf.salt) &&
    (value.passkey === undefined || validPasskeyVault(value.passkey)) &&
    (value.passkeyRemovedAt === undefined || text(value.passkeyRemovedAt)) &&
    (value.secretUpdatedAt === undefined || text(value.secretUpdatedAt)) &&
    text(value.createdAt) && text(value.updatedAt);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function bytesFromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) throw new Error("Secure browser encryption is unavailable.");
  return globalThis.crypto.subtle;
}

async function derivePasswordKey(password: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const material = await subtle().importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle().deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: rounds, salt: salt.buffer.slice(0) as ArrayBuffer },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function derivePasskeyKey(prfOutput: Uint8Array): Promise<CryptoKey> {
  if (prfOutput.length < 32) throw new Error("The passkey did not return enough key material.");
  const material = await subtle().importKey("raw", prfOutput.buffer.slice(prfOutput.byteOffset, prfOutput.byteOffset + prfOutput.byteLength) as ArrayBuffer, "HKDF", false, ["deriveKey"]);
  return subtle().deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32).buffer.slice(0) as ArrayBuffer,
      info: new TextEncoder().encode(passkeyInfo).buffer.slice(0) as ArrayBuffer,
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function encryptText(plaintext: string, key: CryptoKey): Promise<VaultCipher> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await subtle().encrypt(
    { name: "AES-GCM", iv: iv.buffer.slice(0) as ArrayBuffer },
    key,
    new TextEncoder().encode(plaintext),
  );
  return { algorithm: "AES-GCM", iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(encrypted)) };
}

async function decryptText(cipher: VaultCipher, key: CryptoKey): Promise<string> {
  const decrypted = await subtle().decrypt(
    { name: "AES-GCM", iv: bytesFromBase64(cipher.iv).buffer.slice(0) as ArrayBuffer },
    key,
    bytesFromBase64(cipher.data).buffer.slice(0) as ArrayBuffer,
  );
  return new TextDecoder().decode(decrypted);
}

export async function createKeyVault(apiKey: string, password: string, createdAt = new Date().toISOString()): Promise<KeyVault> {
  if (!apiKey.trim()) throw new Error("Enter an API key before encrypting it.");
  if (password.length < 8) throw new Error("Use at least 8 characters for the backup password.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await derivePasswordKey(password, salt, iterations);
  return {
    format: vaultFormat,
    version: 1,
    kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations, salt: bytesToBase64(salt) },
    cipher: await encryptText(apiKey, key),
    secretUpdatedAt: createdAt,
    createdAt,
    updatedAt: createdAt,
  };
}

export async function unlockKeyVault(vault: KeyVault, password: string): Promise<string> {
  try {
    const key = await derivePasswordKey(password, bytesFromBase64(vault.kdf.salt), vault.kdf.iterations);
    return await decryptText(vault.cipher, key);
  } catch {
    throw new Error("The backup password did not unlock this key.");
  }
}

export async function createPasskeyKeyVault(
  apiKey: string,
  prfOutput: Uint8Array,
  credentialId: string,
  prfSalt: string,
  secretUpdatedAt: string,
  createdAt = new Date().toISOString(),
  updatedAt = createdAt,
): Promise<PasskeyKeyVault> {
  if (!apiKey.trim()) throw new Error("Enter an API key before encrypting it.");
  if (!credentialId || !prfSalt) throw new Error("The passkey registration was incomplete.");
  const key = await derivePasskeyKey(prfOutput);
  return {
    credentialId,
    prfSalt,
    secretUpdatedAt,
    cipher: await encryptText(apiKey, key),
    createdAt,
    updatedAt,
  };
}

export async function unlockPasskeyKeyVault(vault: PasskeyKeyVault, prfOutput: Uint8Array): Promise<string> {
  try {
    return await decryptText(vault.cipher, await derivePasskeyKey(prfOutput));
  } catch {
    throw new Error("The passkey did not unlock this key.");
  }
}

export function keyVaultSecretUpdatedAt(vault: KeyVault): string {
  return vault.secretUpdatedAt ?? vault.updatedAt;
}

export function attachPasskeyKeyVault(vault: KeyVault, passkey: PasskeyKeyVault): KeyVault {
  const secretUpdatedAt = keyVaultSecretUpdatedAt(vault);
  if (passkey.secretUpdatedAt !== secretUpdatedAt) throw new Error("The passkey does not match this encrypted key version.");
  const next = { ...vault, secretUpdatedAt, passkey, updatedAt: passkey.updatedAt };
  delete next.passkeyRemovedAt;
  return next;
}

export function detachPasskeyKeyVault(vault: KeyVault, removedAt = new Date().toISOString()): KeyVault {
  const next = { ...vault, secretUpdatedAt: keyVaultSecretUpdatedAt(vault), passkeyRemovedAt: removedAt, updatedAt: removedAt };
  delete next.passkey;
  return next;
}

export async function replaceKeyVault(
  apiKey: string,
  password: string,
  existing?: KeyVault,
  passkeyMaterial?: PasskeyUnlockMaterial,
): Promise<KeyVault> {
  const now = new Date().toISOString();
  const next = await createKeyVault(apiKey, password, now);
  next.createdAt = existing?.createdAt ?? next.createdAt;
  if (existing?.passkey) {
    if (!passkeyMaterial) throw new Error("Use the linked passkey before replacing the encrypted key.");
    if (passkeyMaterial.credentialId !== existing.passkey.credentialId) throw new Error("The linked passkey does not match this encrypted key.");
    next.passkey = await createPasskeyKeyVault(
      apiKey,
      passkeyMaterial.prfOutput,
      existing.passkey.credentialId,
      passkeyMaterial.prfSalt,
      keyVaultSecretUpdatedAt(next),
      existing.passkey.createdAt,
      now,
    );
  } else if (existing?.passkeyRemovedAt) {
    next.passkeyRemovedAt = existing.passkeyRemovedAt;
  }
  return next;
}

export function mergeKeyVaults(local: KeyVault | undefined, remote: KeyVault | undefined): KeyVault | undefined {
  if (!local) return remote;
  if (!remote) return local;
  const localSecretAt = keyVaultSecretUpdatedAt(local);
  const remoteSecretAt = keyVaultSecretUpdatedAt(remote);
  const secretSource = remoteSecretAt > localSecretAt ? remote : local;
  const secretAt = keyVaultSecretUpdatedAt(secretSource);

  const eventFor = (vault: KeyVault): { at: string; passkey?: PasskeyKeyVault } =>
    vault.passkey ? { at: vault.passkey.updatedAt, passkey: vault.passkey } : { at: vault.passkeyRemovedAt ?? "" };
  const localEvent = eventFor(local);
  const remoteEvent = eventFor(remote);
  let passkeyEvent = localEvent;
  if (remoteEvent.at > localEvent.at || (remoteEvent.at === localEvent.at && remoteEvent.passkey === undefined)) {
    passkeyEvent = remoteEvent;
  }

  const merged: KeyVault = {
    ...secretSource,
    secretUpdatedAt: secretAt,
    createdAt: local.createdAt <= remote.createdAt ? local.createdAt : remote.createdAt,
    updatedAt: passkeyEvent.at > secretAt ? passkeyEvent.at : secretAt,
  };
  delete merged.passkey;
  delete merged.passkeyRemovedAt;

  if (passkeyEvent.passkey) {
    if (passkeyEvent.passkey.secretUpdatedAt === secretAt) {
      merged.passkey = passkeyEvent.passkey;
    } else {
      merged.passkeyRemovedAt = passkeyEvent.at;
    }
  } else if (passkeyEvent.at) {
    merged.passkeyRemovedAt = passkeyEvent.at;
  }
  return merged;
}

export async function reencryptKeyVault(vault: KeyVault, password: string, apiKey: string, passkeyMaterial?: PasskeyUnlockMaterial): Promise<KeyVault> {
  await unlockKeyVault(vault, password);
  return replaceKeyVault(apiKey, password, vault, passkeyMaterial);
}
