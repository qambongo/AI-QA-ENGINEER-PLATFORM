import { beforeAll, describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { decryptCredential, encryptCredential } from "../src/crypto.js";

describe("credential crypto (AES-256-GCM)", () => {
  beforeAll(() => {
    process.env.CREDENTIALS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });

  it("round-trips a password", () => {
    const ct = encryptCredential("s3cret-P@ss!");
    expect(decryptCredential(ct)).toBe("s3cret-P@ss!");
  });

  it("produces unique ciphertexts for the same plaintext (random IV)", () => {
    expect(encryptCredential("x")).not.toBe(encryptCredential("x"));
  });

  it("rejects tampered ciphertext", () => {
    const ct = Buffer.from(encryptCredential("x"), "base64");
    ct[ct.length - 1] = ct[ct.length - 1]! ^ 0xff;
    expect(() => decryptCredential(ct.toString("base64"))).toThrow();
  });

  it("rejects garbage input", () => {
    expect(() => decryptCredential("AAAA")).toThrow("Invalid ciphertext");
  });

  it("fails clearly when key is missing", () => {
    const saved = process.env.CREDENTIALS_ENCRYPTION_KEY;
    delete process.env.CREDENTIALS_ENCRYPTION_KEY;
    expect(() => encryptCredential("x")).toThrow("CREDENTIALS_ENCRYPTION_KEY");
    process.env.CREDENTIALS_ENCRYPTION_KEY = saved;
  });
});
