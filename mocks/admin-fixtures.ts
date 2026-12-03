export type AdminTransactionStatus = "paid" | "pending" | "disputed" | "failed";

export interface AdminTransaction {
  id: string;
  eventName: string;
  sellerLegalName: string;
  quantity: number;
  faceValueUGX: number;
  organizerSplitUGX: number;
  pasipayCommissionUGX: number;
  settlementStatus: "T+1 pending" | "settled" | "dispute hold";
  status: AdminTransactionStatus;
}

export type AdminTicketStatus = "active" | "used" | "replaced";

export interface AdminTicket {
  id: string;
  eventName: string;
  ticketType: string;
  status: AdminTicketStatus;
  checkedAt: string | null;
}

export interface AdminNotification {
  id: string;
  title: string;
  detail: string;
  severity: "info" | "warning";
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

export interface AdminAccount {
  id: string;
  name: string;
  email: string;
  status: "active" | "suspended";
  role: "admin";
}

export interface AdminEventDetails {
  id: string;
  name: string;
  sellerLegalName: string;
  status: "draft" | "active" | "suspended" | "completed" | "cancelled";
  date: string;
  venue: string;
  ticketsSold: number;
  ticketsCheckedIn: number;
  grossFaceValueUGX: number;
  organizerSplitUGX: number;
  pasipayCommissionUGX: number;
  providerFeesUGX: number;
  netSettledUGX: number;
  checkIns: Array<{
    ticketId: string;
    ticketType: string;
    checkedAt: string;
  }>;
}

export const adminEventDetails: AdminEventDetails[] = [
  {
    id: "kampala-food-festival",
    name: "Kampala Food Festival",
    sellerLegalName: "Kampala Events Group Limited",
    status: "active",
    date: "2027-01-24",
    venue: "Lugogo Cricket Oval",
    ticketsSold: 3,
    ticketsCheckedIn: 1,
    grossFaceValueUGX: 75000,
    organizerSplitUGX: 67500,
    pasipayCommissionUGX: 7500,
    providerFeesUGX: 0,
    netSettledUGX: 45000,
    checkIns: [
      { ticketId: "T6W3A", ticketType: "Festival entry", checkedAt: "2026-11-29 20:14" },
    ],
  },
];

export const adminTransactions: AdminTransaction[] = [
  {
    id: "TX-1041",
    eventName: "Kampala Food Festival",
    sellerLegalName: "Kampala Events Group Limited",
    quantity: 2,
    faceValueUGX: 50000,
    organizerSplitUGX: 45000,
    pasipayCommissionUGX: 5000,
    settlementStatus: "settled",
    status: "paid",
  },
  {
    id: "TX-1042",
    eventName: "Jazz in the Gardens",
    sellerLegalName: "Garden Sessions Uganda",
    quantity: 1,
    faceValueUGX: 60000,
    organizerSplitUGX: 54000,
    pasipayCommissionUGX: 6000,
    settlementStatus: "T+1 pending",
    status: "pending",
  },
];

export const adminTickets: AdminTicket[] = [
  { id: "K8P2M", eventName: "Kampala Food Festival", ticketType: "Festival entry", status: "active", checkedAt: null },
  { id: "T6W3A", eventName: "Jazz in the Gardens", ticketType: "General entry", status: "used", checkedAt: "2026-11-30 14:20" },
  { id: "C9R4J", eventName: "Kampala Food Festival", ticketType: "VIP entry", status: "replaced", checkedAt: null },
];

export const adminNotifications: AdminNotification[] = [
  { id: "NT-01", title: "Dispute requires review", detail: "Transaction TX-1044 was flagged for a chargeback review.", severity: "warning", createdAt: "2026-11-30 16:10" },
  { id: "NT-02", title: "Settlement reconciliation", detail: "One T+1 settlement record is awaiting gateway confirmation.", severity: "info", createdAt: "2026-11-30 15:40" },
];

export const auditLogs: AuditLog[] = [
  { id: "AU-101", actor: "Chief Admin", action: "Viewed organizer KYC", target: "Kampala Events Group Limited", createdAt: "2026-11-30 16:05" },
  { id: "AU-102", actor: "Operations Admin", action: "Viewed transaction", target: "TX-1041", createdAt: "2026-11-30 15:55" },
];

export const adminAccounts: AdminAccount[] = [
  { id: "ADM-001", name: "Operations Admin", email: "admin@pasipay.local", status: "active", role: "admin" },
  { id: "ADM-002", name: "Prototype Support Admin", email: "support@pasipay.local", status: "suspended", role: "admin" },
];

