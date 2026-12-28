type PesapalRecord = Record<string, unknown>;

const SANDBOX_API = "https://cybqa.pesapal.com/pesapalv3/api";
const LIVE_API = "https://pay.pesapal.com/v3/api";
const LIVE_REDIRECT_HOSTS = new Set(["pay.pesapal.com"]);
const SANDBOX_REDIRECT_HOSTS = new Set(["cybqa.pesapal.com", "demo.pesapal.com"]);

let cachedToken: { value: string; expiresAt: number } | null = null;
let tokenRequest: Promise<string> | null = null;

export class PesapalRequestError extends Error {
  constructor(message: string, readonly status: number | null = null) {
    super(message);
    this.name = "PesapalRequestError";
  }
}

function isRecord(value: unknown): value is PesapalRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isPendingPaymentResponse(value: unknown) {
  if (!isRecord(value) || Number(value.status_code) !== 0 || !isRecord(value.error)) {
    return false;
  }
  return value.error.code === "payment_details_not_found"
    && typeof value.error.message === "string"
    && value.error.message.trim().toLowerCase() === "pending payment";
}

function getCredentials() {
  const consumerKey = process.env.PESAPAL_CONSUMER_KEY;
  const consumerSecret = process.env.PESAPAL_CONSUMER_SECRET;
  const environment = process.env.PESAPAL_ENVIRONMENT;
  const ipnId = process.env.PESAPAL_IPN_ID;
  if (
    (environment !== "sandbox" && environment !== "live")
    || !consumerKey
    || consumerKey === "replace-me"
    || !consumerSecret
    || consumerSecret === "replace-me"
    || !ipnId
    || !/^[0-9a-f-]{36}$/i.test(ipnId)
  ) {
    return null;
  }
  return { consumerKey, consumerSecret, ipnId };
}

function getApiBaseUrl() {
  return process.env.PESAPAL_ENVIRONMENT === "live" ? LIVE_API : SANDBOX_API;
}

export function pesapalIsConfigured() {
  return getCredentials() !== null;
}

export function pesapalRefundIsConfigured() {
  return pesapalIsConfigured() && Boolean(process.env.PESAPAL_REFUND_USERNAME?.trim());
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new PesapalRequestError("Pesapal returned an unreadable response.", response.status);
  }
}

async function requestToken() {
  const credentials = getCredentials();
  if (!credentials) throw new PesapalRequestError("Pesapal configuration is incomplete.");

  const response = await fetch(`${getApiBaseUrl()}/Auth/RequestToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      consumer_key: credentials.consumerKey,
      consumer_secret: credentials.consumerSecret,
    }),
    cache: "no-store",
  });
  const payload = await readJson(response);
  if (!response.ok || !isRecord(payload) || payload.status !== "200" || typeof payload.token !== "string") {
    throw new PesapalRequestError("Pesapal authentication failed.", response.status);
  }

  const expiry = typeof payload.expiryDate === "string" ? Date.parse(payload.expiryDate) : NaN;
  cachedToken = {
    value: payload.token,
    expiresAt: Number.isFinite(expiry) ? expiry - 30_000 : Date.now() + 4 * 60_000,
  };
  return payload.token;
}

async function getToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value;
  if (!tokenRequest) tokenRequest = requestToken().finally(() => { tokenRequest = null; });
  return tokenRequest;
}

async function pesapalRequest(
  path: string,
  init: RequestInit = {},
  options: { allowPendingPayment?: boolean } = {},
) {
  const token = await getToken();
  const response = await fetch(`${getApiBaseUrl()}/${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const payload = await readJson(response);
  const pendingPayment = options.allowPendingPayment && isPendingPaymentResponse(payload);
  if (!pendingPayment
    && (!response.ok || !isRecord(payload) || (payload.status !== undefined && payload.status !== "200"))) {
    throw new PesapalRequestError("Pesapal rejected the request.", response.status);
  }
  return payload;
}

export function getPesapalIpnId() {
  return getCredentials()?.ipnId ?? null;
}

export function isAllowedPesapalRedirect(value: unknown) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    const environment = process.env.PESAPAL_ENVIRONMENT;
    if (environment !== "sandbox" && environment !== "live") return false;
    const allowedHosts = environment === "sandbox" ? SANDBOX_REDIRECT_HOSTS : LIVE_REDIRECT_HOSTS;
    return url.protocol === "https:" && allowedHosts.has(url.hostname);
  } catch {
    return false;
  }
}

export async function submitPesapalOrder(input: {
  reference: string;
  amountUgx: number;
  description: string;
  callbackUrl: string;
  cancellationUrl: string;
  phone: string;
  buyerName: string | null;
}) {
  const notificationId = getPesapalIpnId();
  if (!notificationId) throw new PesapalRequestError("Pesapal IPN registration is not configured.");

  const [firstName, ...lastName] = (input.buyerName || "Ticket Buyer").trim().split(/\s+/);
  const payload = await pesapalRequest("Transactions/SubmitOrderRequest", {
    method: "POST",
    body: JSON.stringify({
      id: input.reference,
      currency: "UGX",
      amount: input.amountUgx,
      description: input.description.slice(0, 100),
      callback_url: input.callbackUrl,
      cancellation_url: input.cancellationUrl,
      notification_id: notificationId,
      billing_address: {
        email_address: "",
        phone_number: input.phone,
        country_code: "UG",
        first_name: firstName.slice(0, 50),
        last_name: lastName.join(" ").slice(0, 50),
      },
    }),
  });

  if (!isRecord(payload)
    || typeof payload.order_tracking_id !== "string"
    || payload.merchant_reference !== input.reference
    || !isAllowedPesapalRedirect(payload.redirect_url)) {
    throw new PesapalRequestError("Pesapal returned an invalid checkout response.");
  }
  return {
    trackingId: payload.order_tracking_id,
    redirectUrl: payload.redirect_url as string,
  };
}

export async function getPesapalTransactionStatus(trackingId: string) {
  const query = new URLSearchParams({ orderTrackingId: trackingId });
  return pesapalRequest(
    `Transactions/GetTransactionStatus?${query.toString()}`,
    { method: "GET" },
    { allowPendingPayment: true },
  );
}

export function parsePesapalStatus(value: unknown) {
  if (!isRecord(value)) return null;
  const amount = typeof value.amount === "number" ? value.amount : Number(value.amount);
  const statusCode = typeof value.status_code === "number" ? value.status_code : Number(value.status_code);
  return {
    amount,
    currency: typeof value.currency === "string" ? value.currency : "",
    confirmationCode: typeof value.confirmation_code === "string" ? value.confirmation_code : null,
    merchantReference: typeof value.merchant_reference === "string" ? value.merchant_reference : "",
    paymentStatus: typeof value.payment_status_description === "string"
      ? value.payment_status_description.toLowerCase()
      : "",
    statusCode,
    isPendingPayment: isPendingPaymentResponse(value),
  };
}

export async function requestPesapalRefund(input: {
  confirmationCode: string;
  amountUgx: number;
  username: string;
  reason: string;
}) {
  if (!input.confirmationCode.trim() || !input.username.trim() || input.amountUgx <= 0) {
    throw new PesapalRequestError("Pesapal refund details are incomplete.");
  }
  return pesapalRequest("Transactions/RefundRequest", {
    method: "POST",
    body: JSON.stringify({
      confirmation_code: input.confirmationCode,
      amount: input.amountUgx,
      username: input.username,
      remarks: input.reason.slice(0, 250),
    }),
  });
}
