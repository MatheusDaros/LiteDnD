export interface PasskeyEnrollment {
  credentialId: string;
  prfSalt: string;
  prfOutput: Uint8Array;
}

interface PrfExtensionOutput {
  prf?: {
    enabled?: boolean;
    results?: {
      first?: BufferSource;
    };
  };
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function buffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function bytesToBase64url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function bytesFromBase64url(data: string): Uint8Array {
  const padded = data.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - data.length % 4) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function copyBufferSource(value: unknown): Uint8Array | null {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  }
  return null;
}

function extensionOutput(credential: PublicKeyCredential): PrfExtensionOutput {
  return credential.getClientExtensionResults() as PrfExtensionOutput;
}

function unavailable(): Error {
  return new Error("This passkey does not support encryption key derivation. Use the backup password instead.");
}

export async function passkeyEncryptionSupported(): Promise<boolean> {
  if (typeof window === "undefined" || !window.isSecureContext || !navigator.credentials || !window.PublicKeyCredential || !crypto.subtle) return false;
  const publicKeyCredential = window.PublicKeyCredential as typeof PublicKeyCredential & {
    getClientCapabilities?: () => Promise<Record<string, boolean>>;
  };
  if (typeof publicKeyCredential.getClientCapabilities !== "function") return false;
  try {
    return (await publicKeyCredential.getClientCapabilities())["extension:prf"] === true;
  } catch {
    return false;
  }
}

export async function authenticatePasskey(credentialId: string, prfSalt: string): Promise<PasskeyEnrollment> {
  if (!navigator.credentials) throw unavailable();
  const credentialBytes = bytesFromBase64url(credentialId);
  const saltBytes = bytesFromBase64url(prfSalt);
  const options = {
    challenge: buffer(randomBytes(32)),
    allowCredentials: [{ type: "public-key" as const, id: buffer(credentialBytes) }],
    userVerification: "required" as const,
    timeout: 60_000,
    extensions: {
      prf: {
        eval: { first: buffer(saltBytes) },
      },
    },
  } as PublicKeyCredentialRequestOptions;
  const credential = await navigator.credentials.get({ publicKey: options }) as PublicKeyCredential | null;
  if (!credential) throw unavailable();
  const output = copyBufferSource(extensionOutput(credential).prf?.results?.first);
  if (!output) throw unavailable();
  return { credentialId, prfSalt, prfOutput: output };
}

export async function createPasskeyEnrollment(): Promise<PasskeyEnrollment> {
  if (!navigator.credentials) throw unavailable();
  const prfSaltBytes = randomBytes(32);
  const options = {
    challenge: buffer(randomBytes(32)),
    rp: { name: "LiteDnD" },
    user: {
      id: buffer(randomBytes(16)),
      name: "litednd-backup",
      displayName: "LiteDnD backup",
    },
    pubKeyCredParams: [
      { type: "public-key" as const, alg: -7 },
      { type: "public-key" as const, alg: -257 },
    ],
    authenticatorSelection: {
      residentKey: "preferred" as const,
      userVerification: "required" as const,
    },
    attestation: "none" as const,
    timeout: 60_000,
    extensions: {
      prf: {
        eval: { first: buffer(prfSaltBytes) },
      },
    },
  } as PublicKeyCredentialCreationOptions;
  const credential = await navigator.credentials.create({ publicKey: options }) as PublicKeyCredential | null;
  if (!credential) throw unavailable();
  const output = extensionOutput(credential);
  if (output.prf?.enabled !== true) throw unavailable();

  const credentialId = bytesToBase64url(new Uint8Array(credential.rawId));
  const prfSalt = bytesToBase64url(prfSaltBytes);
  const immediateOutput = copyBufferSource(output.prf.results?.first);
  if (immediateOutput) return { credentialId, prfSalt, prfOutput: immediateOutput };
  return authenticatePasskey(credentialId, prfSalt);
}

export function passkeyErrorText(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError") return "Passkey confirmation was cancelled or timed out.";
    if (error.name === "NotSupportedError") return "This browser or passkey does not support encrypted unlock.";
  }
  return error instanceof Error && error.message ? error.message : "The passkey could not be used.";
}
