import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, MapPin, TicketCheck } from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getEventStatusInfo } from "@/features/events/event-status";
import OfflineAccountCache from "@/components/pwa/offline-account-cache";

function formatEventDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

export default async function MyTicketsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in?next=/my-tickets");
  if (user.mustChangePassword) redirect("/auth/change-password");

  const supabase = await createClient();
  const [ordersResult, notificationsResult] = await Promise.all([
    supabase.rpc("get_my_ticket_orders"),
    supabase
      .from("event_postponement_notifications")
      .select("event_id, previous_starts_at, new_starts_at, created_at")
      .eq("attendee_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);
  const orders = ordersResult.data;
  const error = ordersResult.error || notificationsResult.error;
  const notificationByEvent = new Map(
    (notificationsResult.data ?? []).map((notification) => [notification.event_id, notification]),
  );
  const roleLabel = user.role
    .replaceAll("_", " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

  return (
    <main className="page-shell">
      <section className="public-layout my-tickets-layout">
        {!error && (
          <OfflineAccountCache
            userId={user.id}
            type="tickets"
            value={{ orders: orders ?? [], notifications: notificationsResult.data ?? [] }}
          />
        )}
        <OfflineAccountCache
          userId={user.id}
          type="profile"
          value={{
            name: user.name,
            email: user.email,
            phone: user.phone,
            roleLabel,
            ticketCount: orders?.reduce((total, order) => total + order.ticket_count, 0) ?? null,
          }}
        />
        <div className="public-heading">
          <p className="eyebrow">Your account</p>
          <h1>My Tickets</h1>
          <p className="intro">Open a paid order to view and save its QR tickets.</p>
        </div>
        <p className="legacy-ticket-notice">
          Bought tickets before creating your account? Use the secure order link from that purchase; older orders are not automatically linked to an account.
        </p>
        {error ? (
          <div className="empty-state draft-status-error" role="alert">
            <h2>Your tickets could not be loaded</h2>
            <p>Refresh to try again. Your order and tickets have not been changed.</p>
          </div>
        ) : !orders?.length ? (
          <div className="empty-state" role="status">
            <h2>No tickets yet</h2>
            <p>Explore events and your completed purchases will appear here.</p>
            <Link className="primary-button" href="/events">Browse events</Link>
          </div>
        ) : (
          <div className="my-tickets-list">
            {orders.map((order) => {
              const eventStatus = getEventStatusInfo({
                status: order.event_status,
                starts_at: order.event_starts_at,
                ends_at: order.event_ends_at,
              });
              return (
                <Link
                  className="my-ticket-card my-ticket-card-link"
                  href={`/order/${encodeURIComponent(order.order_reference)}`}
                  key={order.order_id}
                  aria-label={`${order.status === "paid" ? "View QR tickets" : "View order status"} for ${order.event_name}`}
                >
                  <div className="my-ticket-card-copy">
                    <div className="my-ticket-card-heading">
                      <div>
                        <p className="eyebrow">{order.status === "paid" ? "Payment confirmed" : `Order ${order.status.replaceAll("_", " ")}`}</p>
                        <h2>{order.event_name}</h2>
                      </div>
                      <span className={`status-badge status-${eventStatus.style}`}>{eventStatus.label}</span>
                    </div>
                    {notificationByEvent.has(order.event_id) && (() => {
                      const notice = notificationByEvent.get(order.event_id)!;
                      return (
                        <p className="event-date-change-notice" role="status">
                          Event date changed. It was {formatEventDate(notice.previous_starts_at)} and is now {formatEventDate(notice.new_starts_at)}.
                        </p>
                      );
                    })()}
                    <div className="my-ticket-card-meta">
                      <p><CalendarDays aria-hidden="true" />{formatEventDate(order.event_starts_at)}</p>
                      <p><MapPin aria-hidden="true" />{order.venue}</p>
                    </div>
                    <div className="my-ticket-card-footer">
                      <span><TicketCheck aria-hidden="true" />{order.ticket_count} {order.ticket_count === 1 ? "ticket" : "tickets"}</span>
                      <span className="my-ticket-card-reference">{order.order_reference}</span>
                    </div>
                  </div>
                  <div className="my-ticket-card-actions">
                    <span className="primary-button" aria-hidden="true">
                      {order.status === "paid" ? "View QR tickets" : "View order status"}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
