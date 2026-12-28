"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Search, X } from "lucide-react";
import { useState } from "react";
import {
  filterPublicEvents,
  formatPublicEventCategory,
  getPublicEventCategories,
  getPublicEventHeroImage,
} from "@/features/events/public/public-event-utils";

export type PublicEventListItem = {
  id: string;
  name: string;
  description: string | null;
  venue: string;
  starts_at: string;
  category: string | null;
  banner_image_url: string | null;
  additional_image_urls: string[];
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
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const categories = getPublicEventCategories(events);
  const matches = filterPublicEvents(events, query, selectedCategory);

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
      <div className="public-event-toolbar">
        <label className="field">
          <span>Find an event</span>
          <div className="public-search-field">
            <Search aria-hidden="true" />
            <input
              type="search"
              inputMode="search"
              value={query}
              onChange={(change) => setQuery(change.target.value)}
              placeholder="Search events, venues, or categories"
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
        {categories.length > 0 && (
          <div className="public-event-category-filters" role="group" aria-label="Filter events by category">
            <button
              className={`public-event-category${selectedCategory === null ? " is-active" : ""}`}
              type="button"
              aria-pressed={selectedCategory === null}
              onClick={() => setSelectedCategory(null)}
            >
              All events
            </button>
            {categories.map((category) => (
              <button
                className={`public-event-category${selectedCategory === category ? " is-active" : ""}`}
                key={category}
                type="button"
                aria-pressed={selectedCategory === category}
                onClick={() => setSelectedCategory(category)}
              >
                {formatPublicEventCategory(category)}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="public-search-count" aria-live="polite">
        {matches.length} {matches.length === 1 ? "event" : "events"} available
      </p>
      {matches.length === 0 ? (
        <div className="empty-state" role="status" aria-live="polite">
          <h2>No events found</h2>
          <p>Try another search or browse all event categories.</p>
          <button
            className="secondary-button"
            type="button"
            onClick={() => {
              setQuery("");
              setSelectedCategory(null);
            }}
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="public-event-list" aria-label="Active public events">
          {matches.map((event) => {
            const eventImageUrl = getPublicEventHeroImage(event.banner_image_url, event.additional_image_urls);
            return (
              <article className="public-event-card" key={event.id}>
                <div className="public-event-card-banner">
                  {eventImageUrl ? (
                    <Image
                      src={eventImageUrl}
                      alt={event.banner_image_url ? `${event.name} event banner` : `${event.name} event photo`}
                      fill
                      sizes="(max-width: 640px) 100vw, (max-width: 900px) 50vw, 33vw"
                    />
                  ) : (
                    <div className="public-event-card-banner-placeholder" aria-hidden="true">
                      Event banner coming soon
                    </div>
                  )}
                  <span className="public-event-banner-category">
                    {event.category ? formatPublicEventCategory(event.category) : "Event"}
                  </span>
                </div>
                <div className="public-event-card-content">
                  <h2>{event.name}</h2>
                  <div className="public-event-card-meta">
                    <p><CalendarDays aria-hidden="true" />{formatDate(event.starts_at)}</p>
                    <p><MapPin aria-hidden="true" />{event.venue}</p>
                  </div>
                  {event.description && <p className="event-description">{event.description}</p>}
                </div>
                <div className="public-event-card-actions">
                  <Link className="primary-button" href={`/events/${event.id}`}>
                    <span>View event</span>
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
