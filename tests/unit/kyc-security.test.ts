import { afterEach, describe, expect, it } from "vitest";
import { decryptSensitiveValue, encryptSensitiveValue } from "@/services/kyc/encryption";
import { sanitizeKycFile } from "@/services/kyc/sanitize";
import {
  normalizePayoutBusinessMobile,
  normalizePayoutDestination,
  normalizePayoutName,
  normalizeUgandaMobileNumber,
} from "@/services/payments/payout-validation";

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

  it("normalizes legal names for manual review comparisons", () => {
    expect(normalizePayoutName("ACME EVENTS UGANDA LIMITED")).toBe("ACME EVENTS");
    expect(normalizePayoutName("Acme Events Ltd")).toBe("ACME EVENTS");
  });

  it("validates payout destinations without provider-specific bank codes", () => {
    expect(normalizePayoutDestination({
      country: "UG",
      destinationType: "mtn_momo",
      accountBank: "MTN",
      accountNumber: "+256 771 234 567",
    })).toEqual({ accountBank: "MTN", accountNumber: "256771234567" });
    expect(() => normalizePayoutDestination({
      country: "UG",
      destinationType: "mtn_momo",
      accountBank: "AIRTEL",
      accountNumber: "0771234567",
    })).toThrow(RangeError);
  });

  it("normalizes Uganda and Nigeria payout contact numbers", () => {
    expect(normalizeUgandaMobileNumber("0771234567")).toBe("256771234567");
    expect(normalizePayoutBusinessMobile("NG", "+234 801 234 5678")).toBe("2348012345678");
  });
});
