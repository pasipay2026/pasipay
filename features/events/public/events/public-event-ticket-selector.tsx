"use client";

import { useState } from "react";
import { QrCode, ShieldCheck, TicketCheck } from "lucide-react";
import type { PublicTicketType } from "@/features/events/public/public-event-utils";

function formatUGX(value: number) {
  return `UGX ${value.toLocaleString("en-UG")}`;
}

export default function PublicEventTicketSelector({
  eventId,
  ticketTypes,
  availableTicketTypes,
}: {
  eventId: string;
  ticketTypes: PublicTicketType[];
  availableTicketTypes: PublicTicketType[];
}) {
  const [selectedTicketId, setSelectedTicketId] = useState(availableTicketTypes[0]?.id ?? "");

  return (
    <>
      <section className="ticket-selection-card event-ticket-panel" aria-labelledby="ticket-types-heading">
        <div className="event-ticket-heading">
          <div>
            <p>Secure checkout</p>
            <h2 id="ticket-types-heading">Choose your ticket</h2>
            <span>Choose a ticket type and continue to checkout.</span>
          </div>
          <span className="event-ticket-heading-icon"><TicketCheck aria-hidden="true" /></span>
        </div>
        {ticketTypes.length === 0 ? (
          <p>No ticket types are currently available.</p>
        ) : (
          <form
            id="ticket-selection-form"
            className="ticket-selection-form"
            action={`/checkout/${eventId}`}
            method="get"
          >
            <div className="public-ticket-list">
              {ticketTypes.map((ticket) => {
                const soldOut = ticket.available_capacity === 0;
                const selected = selectedTicketId === ticket.id;
                return (
                  <label
                    className={`public-ticket-row${selected ? " public-ticket-row-selected" : ""}${soldOut ? " public-ticket-row-disabled" : ""}`}
                    key={ticket.id}
                  >
                    <input
                      className="public-ticket-radio"
                      type="radio"
                      name="ticket"
                      value={ticket.id}
                      checked={selectedTicketId === ticket.id}
                      onChange={(event) => setSelectedTicketId(event.currentTarget.value)}
                      disabled={soldOut}
                      required={!soldOut}
                    />
                    <div>
                      <strong>{ticket.name}</strong>
                      {ticket.description && <span>{ticket.description}</span>}
                      <span>
                        {ticket.available_capacity === undefined
                          ? `${ticket.capacity.toLocaleString("en-UG")} capacity configured`
                          : ticket.available_capacity === 0
                            ? "Sold out"
                            : `${ticket.available_capacity.toLocaleString("en-UG")} tickets available`}
                      </span>
                    </div>
                    <b>{formatUGX(ticket.price_ugx)}</b>
                  </label>
                );
              })}
            </div>
            {availableTicketTypes.length > 0 ? (
              <>
                <div className="ticket-selection-actions">
                  <button className="primary-button ticket-card-submit" type="submit">
                    Buy a ticket
                  </button>
                </div>
                <div className="checkout-trust-strip" aria-label="Checkout benefits">
                  <span><ShieldCheck aria-hidden="true" /> Secure payment</span>
                  <span><TicketCheck aria-hidden="true" /> Attendee account required</span>
                  <span><QrCode aria-hidden="true" /> Save your QR ticket</span>
                </div>
              </>
            ) : (
              <p className="sold-out-message" role="status">All ticket types are currently sold out.</p>
            )}
          </form>
        )}
      </section>
      {availableTicketTypes.length > 0 && (
        <div className="mobile-buy-bar">
          <button className="primary-button" type="submit" form="ticket-selection-form">
            Buy a ticket
          </button>
        </div>
      )}
    </>
  );
}
