"use client";

import Link from "next/link";
import { Search, X } from "lucide-react";
import { useState } from "react";

export type PublicEventListItem = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-UG", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Africa/Kampala",
  }).format(new Date(value));
}

export default function PublicEventsList({ events }: { events: PublicEventListItem[] }) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const matches = events.filter((event) =>
    [event.name, event.venue, event.description ?? ""]
      .some((value) => value.toLowerCase().includes(normalizedQuery)),
  );

  if (events.length === 0) {
    return (
      <div className="empty-state">
        <h2>No active events</h2>
        <p>Check again later for an event you can attend.</p>
      </div>
    );
  }

  return (
    <>
      <div className="public-search">
        <label className="field">
          <span>Search events on this page</span>
          <div className="public-search-field">
            <Search aria-hidden="true" />
            <input
              type="search"
              inputMode="search"
              value={query}
              onChange={(change) => setQuery(change.target.value)}
              placeholder="Search this page by name, venue, or details"
              autoComplete="off"
            />
            {query && (
              <button
                className="public-search-clear"
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear event search"
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        </label>
      </div>
      {matches.length === 0 ? (
        <div className="empty-state" role="status" aria-live="polite">
          <h2>No matching events</h2>
          <p>Try a different event name, venue, or search term.</p>
          <button className="secondary-button" type="button" onClick={() => setQuery("")}>Clear search</button>
        </div>
      ) : (
        <div className="public-event-list" aria-label="Active public events">
          {matches.map((event) => (
            <article className="public-event-card" key={event.id}>
              <div>
                <p className="event-date">{formatDate(event.starts_at)}</p>
                <h2>{event.name}</h2>
                <p className="event-meta">{event.venue}</p>
                {event.description && <p className="event-description">{event.description}</p>}
              </div>
              <Link className="primary-button" href={`/events/${event.id}`}>View event</Link>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
