import { createBrandedQrDataUrl } from "@/services/qr";

export function createTicketQrDataUrl(ticketCode: string) {
  return createBrandedQrDataUrl(ticketCode);
}
