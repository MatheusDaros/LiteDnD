const vaultFormat = "litednd-key-vault";
const iterations = 310_000;

export interface KeyVault {
  format: typeof vaultFormat;
  version: 1;
  kdf: {
    algorithm: "PBKDF2";
    hash: "SHA-256";
    iterations: number;
    salt: string;
  };
  cipher: {
    algorithm: "AES-GCM";
    iv: string;
    data: string;
  };
  createdAt: string;
  updatedAt: string;
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === "string";
const base64 = /^[a-z0-9+/]+={0,2}$/i;

export function isKeyVault(value: unknown): value is KeyVault {
  if (!record(value) || !record(value.kdf) || !record(value.cipher)) return false;
  const iterations = value.kdf.iterations;
  return value.format === vaultFormat && value.version === 1 &&
    value.kdf.algorithm === "PBKDF2" && value.kdf.hash === "SHA-256" &&
    typeof iterations === "number" && Number.isSafeInteger(iterations) && iterations > 0 &&
    text(value.kdf.salt) && base64.test(value.kdf.salt) &&
    value.cipher.algorithm === "AES-GCM" && text(value.cipher.iv) && base64.test(value.cipher.iv) &&
    text(value.cipher.data) && base64.test(value.cipher.data) &&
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

async function deriveKey(password: string, salt: Uint8Array, rounds: number): Promise<CryptoKey> {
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

export async function createKeyVault(apiKey: string, password: string, createdAt = new Date().toISOString()): Promise<KeyVault> {
  if (!apiKey.trim()) throw new Error("Enter an API key before encrypting it.");
  if (password.length < 8) throw new Error("Use at least 8 characters for the backup password.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const plaintext = new TextEncoder().encode(apiKey);
  const encrypted = await subtle().encrypt({ name: "AES-GCM", iv: iv.buffer.slice(0) as ArrayBuffer }, key, plaintext);
  return {
    format: vaultFormat,
    version: 1,
    kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations, salt: bytesToBase64(salt) },
    cipher: { algorithm: "AES-GCM", iv: bytesToBase64(iv), data: bytesToBase64(new Uint8Array(encrypted)) },
    createdAt,
    updatedAt: createdAt,
  };
}

export async function unlockKeyVault(vault: KeyVault, password: string): Promise<string> {
  try {
    const key = await deriveKey(password, bytesFromBase64(vault.kdf.salt), vault.kdf.iterations);
    const decrypted = await subtle().decrypt(
      { name: "AES-GCM", iv: bytesFromBase64(vault.cipher.iv).buffer.slice(0) as ArrayBuffer },
      key,
      bytesFromBase64(vault.cipher.data).buffer.slice(0) as ArrayBuffer,
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error("The backup password did not unlock this key.");
  }
}

export async function reencryptKeyVault(vault: KeyVault, password: string, apiKey: string): Promise<KeyVault> {
  await unlockKeyVault(vault, password);
  const next = await createKeyVault(apiKey, password);
  return { ...next, createdAt: vault.createdAt };
}
