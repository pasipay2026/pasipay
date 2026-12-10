
import { timingSafeEqual } from "node:crypto";

export type FlutterwaveDestination =
  | { destinationType: "bank"; accountBank: string; accountNumber: string; branchCode: string }
  | { destinationType: "mtn_momo"; accountBank: "MTN"; accountNumber: string }
  | { destinationType: "airtel_momo"; accountBank: "AIRTEL"; accountNumber: string };

export class FlutterwaveRequestError extends Error {
  constructor(readonly status: number) {
    super("Flutterwave request failed.");
    this.name = "FlutterwaveRequestError";
  }
}

export function flutterwaveIsConfigured() {
  const secret = process.env.FLW_SECRET_KEY;
  const publicKey = process.env.FLW_PUBLIC_KEY;
  const webhookHash = process.env.FLW_WEBHOOK_HASH;
  return Boolean(
    process.env.FLW_ENVIRONMENT === "sandbox"
      && secret
      && secret.startsWith("FLWSECK_TEST-")
      && secret !== "FLWSECK_TEST-replace-me"
      && publicKey
      && publicKey.startsWith("FLWPUBK_TEST-")
      && publicKey !== "FLWPUBK_TEST-replace-me"
      && webhookHash
      && webhookHash !== "replace-with-flutterwave-verif-hash",
  );
}

export function verifyFlutterwaveWebhookHash(request: Request) {
  const supplied = request.headers.get("verif-hash");
  const expected = process.env.FLW_WEBHOOK_HASH;
  if (!supplied || !expected) return false;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length
    && timingSafeEqual(suppliedBytes, expectedBytes);
}

export function normalizePayoutName(value: string) {
  return value
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .replace(/\b(MR|MS|MRS|DR|LTD|LIMITED|UGANDA|CO|COMPANY)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function payoutNameMatchScore(accountName: string, organizerLegalName: string) {
  const accountTokens = new Set(normalizePayoutName(accountName).split(" ").filter(Boolean));
  const organizerTokens = new Set(normalizePayoutName(organizerLegalName).split(" ").filter(Boolean));
  if (accountTokens.size === 0 || organizerTokens.size === 0) return 0;

  const matchingTokens = [...organizerTokens].filter((token) => accountTokens.has(token)).length;
  return Math.round((matchingTokens / organizerTokens.size) * 100);
}

export type MobileMoneyChargeInput = {
  txRef: string;
  amountUgx: number;
  phoneE164: string;
  fullname: string;
  network: "MTN" | "AIRTEL";
  subaccounts?: Array<{
    id: string;
    transaction_charge_type: "flat" | "percentage";
    transaction_charge: number;
  }>;
  meta: Record<string, string>;
};

export function detectUgandaMobileNetwork(phoneE164: string): "MTN" | "AIRTEL" | null {
  const local = phoneE164.replace(/^\+?256/, "").replace(/^0/, "");
  if (/^(77|78|76|79)/.test(local)) return "MTN";
  if (/^(70|75|74|72)/.test(local)) return "AIRTEL";
  return null;
}

async function flutterwaveRequest(path: string, init: RequestInit) {
  const secret = process.env.FLW_SECRET_KEY;
  if (!flutterwaveIsConfigured() || !secret) {
    throw new Error("Sandbox Flutterwave credentials are not configured.");
  }
  const response = await fetch(`https://api.flutterwave.com/v3${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new FlutterwaveRequestError(response.status);
  }
  return payload;
}

export async function initiateSandboxMobileMoneyCharge(input: MobileMoneyChargeInput) {
  const nationalDigits = input.phoneE164.replace(/^\+/, "").replace(/^256/, "");
  return flutterwaveRequest("/charges?type=mobile_money_uganda", {
    method: "POST",
    body: JSON.stringify({
      tx_ref: input.txRef,
      amount: input.amountUgx,
      currency: "UGX",
      email: `sandbox-buyer+${nationalDigits}@pasipay.ug`,
      phone_number: `256${nationalDigits.replace(/^0/, "")}`,
      network: input.network,
      fullname: input.fullname,
      ...(input.subaccounts ? { subaccounts: input.subaccounts } : {}),
      meta: input.meta,
    }),
  });
}

export async function verifySandboxFlutterwaveTransaction(transactionId: string) {
  return flutterwaveRequest(`/transactions/${encodeURIComponent(transactionId)}/verify`, {
    method: "GET",
  });
}

export async function initiateSandboxFlutterwaveRefund(transactionId: string, amountUgx: number) {
  return flutterwaveRequest(`/transactions/${encodeURIComponent(transactionId)}/refund`, {
    method: "POST",
    body: JSON.stringify({ amount: amountUgx }),
  });
}

export async function resolveSandboxPayoutAccount(input: {
  accountBank: string;
  accountNumber: string;
}) {
  return flutterwaveRequest("/accounts/resolve", {
    method: "POST",
    body: JSON.stringify({
      account_bank: input.accountBank,
      account_number: input.accountNumber,
    }),
  });
}

export async function createSandboxSubaccount(input: {
  accountBank: string;
  accountNumber: string;
  businessName: string;
  splitValue: number;
  meta: Record<string, string>;
}) {
  return flutterwaveRequest("/subaccounts", {
    method: "POST",
    body: JSON.stringify({
      country: "UG",
      account_bank: input.accountBank,
      account_number: input.accountNumber,
      business_name: input.businessName,
      split_type: "percentage",
      split_value: input.splitValue,
      meta: input.meta,
    }),
  });
}
