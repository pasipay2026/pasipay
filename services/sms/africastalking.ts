import { timingSafeEqual } from "node:crypto";
import type { SmsProvider, SmsSendRequest } from "@/services/sms/types";

export type SmsCommand =
  | { keyword: "PASIPAY"; action: "BUY"; eventCode: string; tier: string; quantity: number; pin: string }
  | { keyword: "PASIPAY"; action: "LOST"; pin: string }
  | { keyword: "PASIPAY"; action: "CHECK"; ticketCode: string; pin: string };

export function africanTalkingIsConfigured() {
  const apiKey = process.env.AT_API_KEY;
  const webhookSecret = process.env.AT_WEBHOOK_SECRET;
  return Boolean(
    (process.env.AT_ENVIRONMENT === "sandbox" || process.env.AT_USERNAME === "sandbox")
      &&
    apiKey
      && apiKey !== "replace-with-sandbox-api-key"
      && webhookSecret
      && webhookSecret !== "replace-with-random-webhook-secret",
  );
}

export function verifySmsWebhookToken(suppliedSecret: string | null) {
  const expected = process.env.AT_WEBHOOK_SECRET;
  if (!expected || !suppliedSecret) return false;
  const supplied = Buffer.from(suppliedSecret);
  const configured = Buffer.from(expected);
  return supplied.length === configured.length && timingSafeEqual(supplied, configured);
}

export function parsePasiPaySmsCommand(rawBody: string): SmsCommand | null {
  const parts = rawBody.trim().replace(/\s+/g, " ").toUpperCase().split(" ");
  if (parts.shift() !== "PASIPAY") return null;

  const action = parts.shift();
  if (action === "BUY" && parts.length === 4) {
    const [eventCode, tier, quantityText, pin] = parts;
    const quantity = Number(quantityText);
    if (!/^[A-Z0-9_-]{1,32}$/.test(eventCode)
      || !/^[A-Z0-9_-]{1,32}$/.test(tier)
      || !Number.isInteger(quantity)
      || quantity < 1
      || quantity > 20
      || !/^\d{6}$/.test(pin)) return null;
    return { keyword: "PASIPAY", action, eventCode, tier, quantity, pin };
  }
  if (action === "LOST" && parts.length === 1 && /^\d{6}$/.test(parts[0])) {
    return { keyword: "PASIPAY", action, pin: parts[0] };
  }
  if (action === "CHECK" && parts.length === 2
    && /^[A-Z0-9_-]{8,128}$/.test(parts[0])
    && /^\d{6}$/.test(parts[1])) {
    return { keyword: "PASIPAY", action: "CHECK", ticketCode: parts[0], pin: parts[1] };
  }
  return null;
}

export type AfricasTalkingSendResponse = {
  SMSMessageData?: {
    Recipients?: Array<{ status?: string; messageId?: string }>;
  };
};

export async function sendSandboxSms(to: string[], message: string) {
  const apiKey = process.env.AT_API_KEY;
  const username = process.env.AT_USERNAME;
  if (!africanTalkingIsConfigured() || !apiKey || !username) {
    throw new Error("Sandbox Africa's Talking credentials are not configured.");
  }
  const apiHost = process.env.AT_ENVIRONMENT === "sandbox" || username === "sandbox"
    ? "https://api.sandbox.africastalking.com"
    : "https://api.africastalking.com";
  const response = await fetch(`${apiHost}/version1/messaging`, {
    method: "POST",
    headers: {
      apikey: apiKey,
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      username: username || "",
      to: to.join(","),
      message,
      from: process.env.AT_SENDER_ID || "PASIPAY",
    }),
  });
  if (!response.ok) throw new Error("Africa's Talking SMS request failed.");
  const result = await response.json() as AfricasTalkingSendResponse;
  const recipient = result.SMSMessageData?.Recipients?.[0];
  if (!recipient?.messageId || !recipient.status || !/^(?:sent|success)/i.test(recipient.status)) {
    throw new Error("Africa's Talking did not accept the SMS.");
  }
  return result;
}

export class SandboxSmsProvider implements SmsProvider {
  async send(request: SmsSendRequest) {
    console.info("[PasiPay sandbox SMS]", {
      recipientCount: request.to.length,
      messageLength: request.message.length,
      senderId: request.senderId || "PASIPAY",
    });
    return { providerMessageIds: [] };
  }
}

export class AfricasTalkingSmsProvider implements SmsProvider {
  async send(request: SmsSendRequest) {
    const response = await sendSandboxSms(request.to, request.message);
    const providerMessageIds = (response.SMSMessageData?.Recipients ?? [])
      .map((recipient) => recipient.messageId)
      .filter((id): id is string => Boolean(id));
    return { providerMessageIds };
  }
}
