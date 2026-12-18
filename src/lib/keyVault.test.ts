import { describe, expect, it } from "vitest";
import { createKeyVault, isKeyVault, reencryptKeyVault, unlockKeyVault } from "./keyVault";

const password = "correct horse battery staple";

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
