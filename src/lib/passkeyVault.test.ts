import { describe, expect, it } from "vitest";
import { bytesFromBase64url, bytesToBase64url } from "./passkeyVault";

describe("passkey base64url encoding", () => {
  it("round-trips byte values without base64 padding characters", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = bytesToBase64url(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect([...bytesFromBase64url(encoded)]).toEqual([...bytes]);
  });

  it("decodes padded and unpadded values", () => {
    expect([...bytesFromBase64url("c2FsdA")]).toEqual([...bytesFromBase64url("c2FsdA==")]);
  });
});
