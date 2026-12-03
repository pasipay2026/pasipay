export function efrisAdapterIsConfigured() {
  const endpoint = process.env.EFRIS_ADAPTER_URL;
  const token = process.env.EFRIS_ADAPTER_TOKEN;
  return Boolean(endpoint && token);
}

export async function submitCommissionInvoice(input: {
  invoiceId: string;
  orderReference: string;
  sellerLegalName: string;
  commissionAmountUgx: number;
}) {
  const endpoint = process.env.EFRIS_ADAPTER_URL;
  const token = process.env.EFRIS_ADAPTER_TOKEN;
  if (!endpoint || !token) throw new Error("The EFRIS adapter is not configured.");

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `pasipay-commission:${input.invoiceId}`,
    },
    body: JSON.stringify({
      invoice_type: "disclosed_agency_commission",
      invoice_reference: input.invoiceId,
      order_reference: input.orderReference,
      seller_legal_name: input.sellerLegalName,
      issuer_legal_name: "PasiTechnologies Limited",
      currency: "UGX",
      commission_amount_ugx: input.commissionAmountUgx,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok || !result || typeof result !== "object" || !("reference" in result)
    || typeof result.reference !== "string") {
    throw new Error("The EFRIS adapter did not accept the commission invoice.");
  }
  return result.reference;
}
