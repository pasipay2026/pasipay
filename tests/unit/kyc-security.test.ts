import { afterEach, describe, expect, it } from "vitest";
import { decryptSensitiveValue, encryptSensitiveValue } from "@/services/kyc/encryption";
import { sanitizeKycFile } from "@/services/kyc/sanitize";
import { payoutNameMatchScore } from "@/services/payments/flutterwave";

const originalEncryptionKey = process.env.PAYOUT_ENCRYPTION_KEY;

afterEach(() => {
  if (originalEncryptionKey === undefined) delete process.env.PAYOUT_ENCRYPTION_KEY;
  else process.env.PAYOUT_ENCRYPTION_KEY = originalEncryptionKey;
});

describe("KYC data protections", () => {
  it("encrypts payout identifiers with authenticated encryption and decrypts only with the configured key", () => {
    process.env.PAYOUT_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const encrypted = encryptSensitiveValue("256771234567");

    expect(encrypted.ciphertext).not.toContain("256771234567");
    expect(decryptSensitiveValue(encrypted)).toBe("256771234567");
    expect(() => decryptSensitiveValue({ ...encrypted, authTag: Buffer.alloc(16).toString("base64") })).toThrow();
  });

  it("removes EXIF APP1 segments from JPEG documents before storage", () => {
    const jpegWithExif = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08]),
      Buffer.from("Exif\u0000\u0000", "binary"),
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0xff, 0xd9]),
    ]);

    const sanitized = sanitizeKycFile("image/jpeg", jpegWithExif);
    expect(sanitized.includes(Buffer.from("Exif"))).toBe(false);
    expect(sanitized.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  });

  it("scores matched legal-name tokens against the Organizer's full legal name", () => {
    expect(payoutNameMatchScore("ACME EVENTS UGANDA LIMITED", "Acme Events Ltd")).toBe(100);
    expect(payoutNameMatchScore("ACME EVENTS", "Acme Events Namusoke")).toBe(67);
    expect(payoutNameMatchScore("", "Organizer Name")).toBe(0);
  });
});
