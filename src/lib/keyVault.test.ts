import { describe, expect, it } from "vitest";
import {
  attachPasskeyKeyVault,
  createKeyVault,
  createPasskeyKeyVault,
  isKeyVault,
  reencryptKeyVault,
  replaceKeyVault,
  unlockKeyVault,
  mergeKeyVaults,
  unlockPasskeyKeyVault,
} from "./keyVault";

const password = "correct horse battery staple";
const prfOutput = new Uint8Array(32).fill(7);
const otherPrfOutput = new Uint8Array(32).fill(9);
const prfSalt = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("encrypted API key vault", () => {
  it("round-trips an API key without storing plaintext or password material", async () => {
    const vault = await createKeyVault("fixture-api-key", password, "2026-12-17T00:00:00.000Z");
    expect(isKeyVault(vault)).toBe(true);
    expect(JSON.stringify(vault)).not.toContain("fixture-api-key");
    expect(JSON.stringify(vault)).not.toContain(password);
    expect(await unlockKeyVault(vault, password)).toBe("fixture-api-key");
  });

  it("rejects wrong passwords and tampered ciphertext", async () => {
    const vault = await createKeyVault("fixture-api-key", password);
    await expect(unlockKeyVault(vault, "wrong-password")).rejects.toThrow("did not unlock");
    const tampered = structuredClone(vault);
    tampered.cipher.data = tampered.cipher.data.slice(0, -4) + "AAAA";
    await expect(unlockKeyVault(tampered, password)).rejects.toThrow("did not unlock");
  });

  it("requires the old password before re-encrypting a changed key", async () => {
    const vault = await createKeyVault("old-key", password, "2026-12-17T00:00:00.000Z");
    await expect(reencryptKeyVault(vault, "wrong-password", "new-key")).rejects.toThrow("did not unlock");
    const next = await reencryptKeyVault(vault, password, "new-key");
    expect(next.createdAt).toBe(vault.createdAt);
    expect(next.updatedAt).not.toBe(vault.updatedAt);
    expect(await unlockKeyVault(next, password)).toBe("new-key");
  });

  it("rejects malformed vault data", () => {
    expect(isKeyVault(null)).toBe(false);
    expect(isKeyVault({ format: "litednd-key-vault", version: 1 })).toBe(false);
  });
});

describe("passkey API key vault", () => {
  it("round-trips the same key through password and passkey copies", async () => {
    const passwordVault = await createKeyVault("fixture-api-key", password, "2026-12-17T00:00:00.000Z");
    const passkey = await createPasskeyKeyVault("fixture-api-key", prfOutput, "credential-id", prfSalt, "2026-12-17T00:00:00.000Z", "2026-12-17T01:00:00.000Z");
    const vault = attachPasskeyKeyVault(passwordVault, passkey);
    expect(isKeyVault(vault)).toBe(true);
    expect(JSON.stringify(vault)).not.toContain("fixture-api-key");
    expect(await unlockKeyVault(vault, password)).toBe("fixture-api-key");
    expect(await unlockPasskeyKeyVault(passkey, prfOutput)).toBe("fixture-api-key");
  });

  it("rejects different passkey key material and malformed passkey metadata", async () => {
    const passkey = await createPasskeyKeyVault("fixture-api-key", prfOutput, "credential-id", prfSalt, "2026-12-17T00:00:00.000Z");
    await expect(unlockPasskeyKeyVault(passkey, otherPrfOutput)).rejects.toThrow("passkey did not unlock");
    const vault = attachPasskeyKeyVault(await createKeyVault("fixture-api-key", password, "2026-12-17T00:00:00.000Z"), passkey);
    expect(isKeyVault({ ...vault, passkey: { ...passkey, credentialId: "not/base64url" } })).toBe(false);
    expect(isKeyVault({ ...vault, passkey: { ...passkey, prfSalt: "not/base64url" } })).toBe(false);
    expect(isKeyVault({ ...vault, passkey: { ...passkey, prfSalt: "c2FsdA" } })).toBe(false);
  });

  it("requires the linked passkey when replacing a passkey-enabled vault", async () => {
    const originalPasskey = await createPasskeyKeyVault("old-key", prfOutput, "credential-id", prfSalt, "2026-12-17T00:00:00.000Z", "2026-12-17T00:30:00.000Z");
    const original = attachPasskeyKeyVault(await createKeyVault("old-key", password, "2026-12-17T00:00:00.000Z"), originalPasskey);
    await expect(replaceKeyVault("new-key", password, original)).rejects.toThrow("linked passkey");
    await expect(replaceKeyVault("new-key", password, original, {
      credentialId: "other-credential",
      prfSalt: prfSalt,
      prfOutput,
    })).rejects.toThrow("does not match");

    const next = await replaceKeyVault("new-key", "new password", original, {
      credentialId: "credential-id",
      prfSalt: prfSalt,
      prfOutput,
    });
    expect(next.passkey?.createdAt).toBe(originalPasskey.createdAt);
    expect(await unlockKeyVault(next, "new password")).toBe("new-key");
    expect(await unlockPasskeyKeyVault(next.passkey!, prfOutput)).toBe("new-key");
  });
});

describe("merging key vaults", () => {
  const t1 = "2026-12-17T01:00:00.000Z";
  const t2 = "2026-12-17T02:00:00.000Z";
  const t3 = "2026-12-17T03:00:00.000Z";

  function vaultVersion(secretAt: string, updatedAt = secretAt) {
    return {
      format: "litednd-key-vault" as const,
      version: 1 as const,
      kdf: { algorithm: "PBKDF2" as const, hash: "SHA-256" as const, iterations: 1, salt: "AA==" },
      cipher: { algorithm: "AES-GCM" as const, iv: "AA==", data: btoa(secretAt) },
      secretUpdatedAt: secretAt,
      createdAt: t1,
      updatedAt,
    };
  }

  function passkeyVersion(secretAt: string, eventAt: string) {
    return {
      credentialId: "credential-id",
      prfSalt,
      secretUpdatedAt: secretAt,
      cipher: { algorithm: "AES-GCM" as const, iv: "AA==", data: btoa(secretAt) },
      createdAt: eventAt,
      updatedAt: eventAt,
    };
  }

  it("does not let a passkey-only edit roll back a newer key rotation", () => {
    const stale = { ...vaultVersion(t1), passkey: passkeyVersion(t1, t3), updatedAt: t3 };
    const rotated = vaultVersion(t2);
    const merged = mergeKeyVaults(stale, rotated);
    expect(merged?.cipher.data).toBe(rotated.cipher.data);
    expect(merged?.secretUpdatedAt).toBe(t2);
    expect(merged?.passkey).toBeUndefined();
    expect(merged?.passkeyRemovedAt).toBe(t3);
  });

  it("preserves the original secret timestamp when linking a legacy vault", () => {
    const legacy = vaultVersion(t1) as Omit<ReturnType<typeof vaultVersion>, "secretUpdatedAt"> & { secretUpdatedAt?: string };
    delete legacy.secretUpdatedAt;
    const linked = attachPasskeyKeyVault(legacy, passkeyVersion(t1, t3));
    expect(linked.secretUpdatedAt).toBe(t1);
    const merged = mergeKeyVaults(linked, vaultVersion(t2));
    expect(merged?.secretUpdatedAt).toBe(t2);
    expect(merged?.passkey).toBeUndefined();
  });

  it("keeps a passkey that belongs to the winning key version", () => {
    const base = vaultVersion(t1);
    const linked = { ...base, passkey: passkeyVersion(t1, t3), updatedAt: t3 };
    const merged = mergeKeyVaults(linked, base);
    expect(merged?.passkey?.credentialId).toBe("credential-id");
    expect(merged?.passkeyRemovedAt).toBeUndefined();
  });

  it("keeps a newer passkey removal from resurrecting an older link", () => {
    const removed = { ...vaultVersion(t1), passkeyRemovedAt: t3, updatedAt: t3 };
    const linked = { ...vaultVersion(t1), passkey: passkeyVersion(t1, t2), updatedAt: t2 };
    const merged = mergeKeyVaults(removed, linked);
    expect(merged?.passkey).toBeUndefined();
    expect(merged?.passkeyRemovedAt).toBe(t3);
  });

  it("keeps a passkey recreated during the winning rotation", () => {
    const rotatedLinked = { ...vaultVersion(t2), passkey: passkeyVersion(t2, t2), updatedAt: t2 };
    const merged = mergeKeyVaults(vaultVersion(t1), rotatedLinked);
    expect(merged?.passkey?.secretUpdatedAt).toBe(t2);
    expect(merged?.passkeyRemovedAt).toBeUndefined();
  });
});
