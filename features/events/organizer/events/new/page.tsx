"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, ImagePlus, LoaderCircle, MapPin, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { getApiData, getApiErrorMessage } from "@/lib/api/client";
import {
  initialEventDraft,
  isMockEventDraft,
  type MockEventDraft,
  type MockTicket,
} from "@/mocks/event-draft";
import {
  EVENT_CATEGORIES,
  isEventCategory,
} from "@/features/events/event-categories";
import EventShareQr from "@/features/events/event-share-qr";
import { getMinimumEventDate } from "@/features/events/event-date";
import { getGoogleMapsUrl } from "@/features/events/public/public-event-utils";
import { isValidTicketPrice } from "@/features/events/ticket-validation";

const emptyTicket = (id: number): MockTicket => ({
  id,
  name: "",
  price: "",
  capacity: "",
});

const DRAFT_KEY = "pasipay-event-draft";

type DraftStatus = "idle" | "loading" | "saved" | "error";
type DraftRetryAction = "load" | "save" | null;

function formatUGX(value: string) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return "";
  return `UGX ${Math.round(number).toLocaleString("en-UG")}`;
}

export default function EventSetupPage() {
  const [form, setForm] = useState<MockEventDraft>(initialEventDraft);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [mode, setMode] = useState<"editing" | "review" | "saved">("editing");
  const [savingEvent, setSavingEvent] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [createdEventId, setCreatedEventId] = useState("");
  const [draftStatus, setDraftStatus] = useState<DraftStatus>("loading");
  const [draftStatusMessage, setDraftStatusMessage] = useState("");
  const [draftRetryAction, setDraftRetryAction] = useState<DraftRetryAction>(null);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [uploadingGalleryIndex, setUploadingGalleryIndex] = useState<number | null>(null);
  const [mediaUploadError, setMediaUploadError] = useState("");
  const eventCreateRequest = useRef<{ body: string; key: string } | null>(null);
  const generatedEventKeyword = useRef("");

  useEffect(() => {
    loadDraft();
  }, []);

  function loadDraft() {
    setDraftStatus("loading");
    setDraftStatusMessage("");
    setDraftRetryAction(null);

    try {
      const saved = window.localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (isMockEventDraft(parsed)) {
          setForm({
            ...initialEventDraft,
            ...parsed,
            category: parsed.category ?? "",
            keyword: parsed.keyword ?? parsed.smsCode ?? initialEventDraft.keyword,
            locationMapUrl: parsed.locationMapUrl ?? "",
            bannerImageUrl: parsed.bannerImageUrl ?? "",
            additionalImageUrls: parsed.additionalImageUrls ?? [],
            gatewayFeeBearer: parsed.gatewayFeeBearer ?? "organizer",
          });
        } else {
          window.localStorage.removeItem(DRAFT_KEY);
          setDraftStatus("error");
          setDraftStatusMessage("The saved browser draft could not be read. A new local draft is ready.");
          setDraftRetryAction("load");
          return;
        }
      }
      setDraftStatus("idle");
    } catch {
      setDraftStatus("error");
      setDraftStatusMessage("Draft storage is unavailable in this browser. You can continue and retry saving.");
      setDraftRetryAction("load");
    }
  }

  function updateField<K extends keyof Omit<MockEventDraft, "tickets">>(
    field: K,
    value: MockEventDraft[K],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: "" }));
  }

  function updateTicket(id: number, field: keyof Omit<MockTicket, "id">, value: string) {
    setForm((current) => ({
      ...current,
      tickets: current.tickets.map((ticket) =>
        ticket.id === id ? { ...ticket, [field]: value } : ticket,
      ),
    }));
    setErrors((current) => ({ ...current, [`ticket-${id}-${field}`]: "" }));
  }

  function addAdditionalImage() {
    if (form.additionalImageUrls.length >= 3) return;
    setForm((current) => ({
      ...current,
      additionalImageUrls: [...current.additionalImageUrls, ""],
    }));
  }

  async function removeStoredMedia(url: string) {
    setMediaUploadError("");
    try {
      const response = await fetch("/api/v1/organizer/event-media", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setMediaUploadError(getApiErrorMessage(result, "The stored image could not be removed."));
        return false;
      }
      return true;
    } catch {
      setMediaUploadError("The stored image could not be removed. Check your connection and try again.");
      return false;
    }
  }

  async function removeBanner() {
    if (!form.bannerImageUrl) return;
    if (await removeStoredMedia(form.bannerImageUrl)) {
      setForm((current) => ({ ...current, bannerImageUrl: "" }));
    }
  }

  async function removeAdditionalImage(index: number) {
    const url = form.additionalImageUrls[index];
    if (url && !(await removeStoredMedia(url))) return;
    setForm((current) => ({
      ...current,
      additionalImageUrls: current.additionalImageUrls.filter((_, urlIndex) => urlIndex !== index),
    }));
    setErrors((current) => ({ ...current, [`additionalImage-${index}`]: "" }));
  }

  async function uploadMedia(file: File, kind: "banner" | "gallery", galleryIndex?: number) {
    setMediaUploadError("");
    if (kind === "banner") setUploadingBanner(true);
    else setUploadingGalleryIndex(galleryIndex ?? null);

    try {
      const body = new FormData();
      body.set("file", file);
      body.set("kind", kind);
      const response = await fetch("/api/v1/organizer/event-media", {
        method: "POST",
        body,
      });
      const result: unknown = await response.json();
      if (!response.ok) {
        setMediaUploadError(getApiErrorMessage(result, "The image could not be uploaded."));
        return;
      }
      const payload = getApiData(result);
      if (!payload || typeof payload !== "object" || !("url" in payload) || typeof payload.url !== "string") {
        setMediaUploadError("The uploaded image response was incomplete. Please try again.");
        return;
      }
      const mediaUrl = payload.url;

      if (kind === "banner") {
        setForm((current) => ({ ...current, bannerImageUrl: mediaUrl }));
        setErrors((current) => ({ ...current, bannerImageUrl: "" }));
      } else if (galleryIndex !== undefined) {
        setForm((current) => ({
          ...current,
          additionalImageUrls: current.additionalImageUrls.map((url, index) =>
            index === galleryIndex ? mediaUrl : url
          ),
        }));
        setErrors((current) => ({ ...current, [`additionalImage-${galleryIndex}`]: "" }));
      }
    } catch {
      setMediaUploadError("The image could not be uploaded. Check your connection and try again.");
    } finally {
      if (kind === "banner") setUploadingBanner(false);
      else setUploadingGalleryIndex(null);
    }
  }

  function addTicket() {
    const nextId = Math.max(0, ...form.tickets.map((ticket) => ticket.id)) + 1;
    setForm((current) => ({
      ...current,
      tickets: [...current.tickets, emptyTicket(nextId)],
    }));
  }

  function removeTicket(id: number) {
    if (form.tickets.length === 1) return;
    setForm((current) => ({
      ...current,
      tickets: current.tickets.filter((ticket) => ticket.id !== id),
    }));
  }

  function saveDraft() {
    try {
      window.localStorage.setItem(DRAFT_KEY, JSON.stringify(form));
      setDraftStatus("saved");
      setDraftStatusMessage("Local progress saved in this browser.");
      setDraftRetryAction(null);
      window.setTimeout(() => {
        setDraftStatus("idle");
        setDraftStatusMessage("");
      }, 2500);
    } catch {
      setDraftStatus("error");
      setDraftStatusMessage("The draft could not be saved in this browser. Your entered details are still available.");
      setDraftRetryAction("save");
    }
  }

  function validate() {
    const nextErrors: Record<string, string> = {};
    const minimumEventDate = getMinimumEventDate();
    if (!form.eventName.trim()) nextErrors.eventName = "Enter an event name.";
    if (!isEventCategory(form.category)) nextErrors.category = "Choose an event category.";
    if (!form.date) nextErrors.date = "Choose an event date.";
    else if (form.date < minimumEventDate) nextErrors.date = "Choose a date from tomorrow onward.";
    if (!form.time) nextErrors.time = "Enter a start time.";
    if (!form.venue.trim()) nextErrors.venue = "Enter a venue.";
    if (form.locationMapUrl.trim() && !getGoogleMapsUrl(form.locationMapUrl)) {
      nextErrors.locationMapUrl = "Paste a valid Google Maps link.";
    }
    form.tickets.forEach((ticket) => {
      if (!ticket.name.trim()) {
        nextErrors[`ticket-${ticket.id}-name`] = "Enter a ticket name.";
      } else {
        const duplicate = form.tickets.some((other) =>
          other.id !== ticket.id &&
          other.name.trim().toLowerCase() === ticket.name.trim().toLowerCase()
        );
        if (duplicate) nextErrors[`ticket-${ticket.id}-name`] = "Ticket names must be different.";
      }
      if (!ticket.price) {
        nextErrors[`ticket-${ticket.id}-price`] = "Enter a price.";
      } else if (!isValidTicketPrice(ticket.price)) {
        nextErrors[`ticket-${ticket.id}-price`] = "Price must be a whole number greater than 0.";
      }
      if (!ticket.capacity) {
        nextErrors[`ticket-${ticket.id}-capacity`] = "Enter available capacity.";
      } else if (!/^\d+$/.test(ticket.capacity) || Number(ticket.capacity) < 1) {
        nextErrors[`ticket-${ticket.id}-capacity`] = "Capacity must be at least 1.";
      }
    });

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  }

  function reviewEvent(event: FormEvent) {
    event.preventDefault();
    if (validate()) setMode("review");
  }

  async function createEventDraft() {
    setSavingEvent(true);
    setSaveError("");

    try {
      if (!generatedEventKeyword.current) {
        generatedEventKeyword.current = `EVT-${crypto.randomUUID().replace(/-/g, "").slice(0, 24).toUpperCase()}`;
      }
      const body = JSON.stringify({
        name: form.eventName.trim(),
        description: form.description.trim() || null,
        venue: form.venue.trim(),
        location_map_url: form.locationMapUrl.trim() || null,
        banner_image_url: form.bannerImageUrl.trim() || null,
        additional_image_urls: form.additionalImageUrls.map((url) => url.trim()).filter(Boolean),
        keyword: generatedEventKeyword.current,
        category: form.category,
        starts_at: new Date(`${form.date}T${form.time}:00+03:00`).toISOString(),
        gateway_fee_bearer: form.gatewayFeeBearer,
        ticket_types: form.tickets.map((ticket) => ({
          name: ticket.name.trim(),
          price_ugx: Number(ticket.price),
          capacity: Number(ticket.capacity),
        })),
      });
      let createRequest = eventCreateRequest.current;
      if (!createRequest || createRequest.body !== body) {
        createRequest = { body, key: crypto.randomUUID() };
        eventCreateRequest.current = createRequest;
      }

      const response = await fetch("/api/v1/organizer/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": createRequest.key,
        },
        body,
      });
      const result: unknown = await response.json();

      if (!response.ok) {
        setSaveError(getApiErrorMessage(result, "The event draft could not be saved."));
        return;
      }
      const payload = getApiData(result);
      if (!payload || typeof payload !== "object" || !("id" in payload) || typeof payload.id !== "string") {
        setSaveError("The event draft response was incomplete. Retry to safely check the same request.");
        return;
      }

      setCreatedEventId(payload.id);
      setMode("saved");
    } catch {
      setSaveError("The event draft could not be saved. Check your connection and try again.");
    } finally {
      setSavingEvent(false);
    }
  }

  if (mode === "saved") {
    return (
      <main className="page-shell">
        <header className="topbar">
          <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
          <div className="topbar-actions">
            <Link className="topbar-link topbar-back" href="/" aria-label="Back to home" title="Back to home">
              <ArrowLeft aria-hidden="true" />
            </Link>
            <Link className="topbar-link" href="/organizer/events">My events</Link>
            <span className="step">Draft saved</span>
          </div>
        </header>
        <section className="success-card" role="status">
          <div className="success-mark" aria-hidden="true" />
          <p className="eyebrow">Event draft saved</p>
          <h1>{form.eventName}</h1>
          <p className="success-copy">
            Your draft and ticket types are saved to your PasiPay account. It is not published.
            Your event requires KYC approval before activation. Paid attendees can save their QR tickets from the order page.
          </p>
          {createdEventId && <EventShareQr eventId={createdEventId} />}
          <Link className="primary-button" href={`/organizer/events/${createdEventId}`}>View saved draft</Link>
        </section>
      </main>
    );
  }

  if (mode === "review") {
    return (
      <main className="page-shell">
        <header className="topbar">
          <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
          <div className="topbar-actions">
            <Link className="topbar-link topbar-back" href="/" aria-label="Back to home" title="Back to home">
              <ArrowLeft aria-hidden="true" />
            </Link>
            <Link className="topbar-link" href="/organizer/events">My events</Link>
            <span className="step">Draft review</span>
          </div>
        </header>
        <section className="review-layout">
          <div>
            <p className="eyebrow">Final review</p>
            <h1>Check the event details</h1>
            <p className="intro">Review the details before saving this draft.</p>
            <p className="prototype-note">This saves a draft only. Activation requires verified KYC and a payout account.</p>
          </div>

          <div className="review-card">
            <div className="review-section">
              <div className="section-heading">
                <h2>Event information</h2>
                <button type="button" className="text-button" onClick={() => setMode("editing")}>Edit</button>
              </div>
              <dl>
                <div><dt>Event name</dt><dd>{form.eventName}</dd></div>
                <div>
                  <dt>Event category</dt>
                  <dd>{EVENT_CATEGORIES.find((category) => category.value === form.category)?.label}</dd>
                </div>
                <div><dt>Date and time</dt><dd>{form.date} at {form.time}</dd></div>
                <div><dt>Venue</dt><dd>{form.venue}</dd></div>
                {form.locationMapUrl && (
                  <div>
                    <dt>Google Maps location</dt>
                    <dd>
                      <a className="review-link" href={form.locationMapUrl} target="_blank" rel="noreferrer">
                        Open venue in Google Maps
                      </a>
                    </dd>
                  </div>
                )}
                {form.description && <div><dt>Description</dt><dd>{form.description}</dd></div>}
                {form.bannerImageUrl && (
                  <div>
                    <dt>Event banner</dt>
                    <dd>
                      <img className="review-image" src={form.bannerImageUrl} alt="Event banner preview" />
                    </dd>
                  </div>
                )}
                {form.additionalImageUrls.some(Boolean) && (
                  <div>
                    <dt>Gallery images</dt>
                    <dd className="review-image-grid">
                      {form.additionalImageUrls.filter(Boolean).map((url) => (
                        <img className="review-image" src={url} alt="Event gallery preview" key={url} />
                      ))}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Gateway processing fee</dt>
                  <dd>{form.gatewayFeeBearer === "buyer" ? "Added to the buyer's checkout total" : "Absorbed by the Organizer"}</dd>
                </div>
                <div><dt>Ticket access</dt><dd>Paid attendees can view and save QR tickets from their order page.</dd></div>
              </dl>
            </div>

            <div className="review-section">
              <h2>Ticket types</h2>
              <div className="ticket-summary">
                {form.tickets.map((ticket) => (
                  <div className="ticket-summary-row" key={ticket.id}>
                    <div>
                      <strong>{ticket.name}</strong>
                      <span>{ticket.capacity} tickets available</span>
                    </div>
                    <b>{formatUGX(ticket.price)}</b>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="sticky-actions">
            <button
              type="button"
              className="back-icon-button"
              onClick={() => setMode("editing")}
              aria-label="Back to event editing"
              title="Back to event editing"
            >
              <ArrowLeft aria-hidden="true" />
            </button>
            {saveError && <p className="error" role="alert">{saveError}</p>}
            <button type="button" className="primary-button" onClick={createEventDraft} disabled={savingEvent}>
              {savingEvent ? "Saving draft..." : "Save draft"}
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (mode === "editing" && draftStatus === "loading") {
    return (
      <section className="loading-stage" aria-busy="true">
        <LoadingSpinner label="Checking this browser for saved local progress" size="lg" />
      </section>
    );
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <div className="topbar-actions">
          <Link className="topbar-link topbar-back" href="/" aria-label="Back to home" title="Back to home">
            <ArrowLeft aria-hidden="true" />
          </Link>
          <span className="step">Event setup</span>
        </div>
      </header>

      <form className="setup-layout" onSubmit={reviewEvent} noValidate>
        <div className="form-heading">
          <p className="eyebrow">New event</p>
          <h1>Set up your event</h1>
          <p className="intro">Add the details buyers will need to find and request tickets.</p>
          <p className="prototype-note">Unpublished event drafts are saved to your PasiPay account when you submit. Local progress stays in this browser.</p>
        </div>

        {draftStatusMessage && (
          <div
            className={`draft-status ${draftStatus === "error" ? "draft-status-error" : "draft-status-success"}`}
            role={draftStatus === "error" ? "alert" : "status"}
            aria-live="polite"
          >
            <span>{draftStatusMessage}</span>
            {draftStatus === "error" && (
              <button
                type="button"
                className="text-button"
                onClick={draftRetryAction === "save" ? saveDraft : loadDraft}
              >
                Retry
              </button>
            )}
          </div>
        )}

        <section className="form-card">
          <div className="card-heading">
            <span className="section-number">1</span>
            <div><h2>Event information</h2><p>Tell buyers what is happening.</p></div>
          </div>

          <div className="field-grid">
            <label className="field field-wide">
              <span>Event name <em>Essential</em></span>
              <input
                id="event-name"
                value={form.eventName}
                onChange={(event) => updateField("eventName", event.target.value)}
                placeholder="e.g. Ebivolu Music Night"
                aria-invalid={Boolean(errors.eventName)}
                aria-describedby={errors.eventName ? "event-name-error" : undefined}
              />
              {errors.eventName && <small className="error" id="event-name-error">{errors.eventName}</small>}
            </label>

            <label className="field field-wide">
              <span>Event category <em>Essential</em></span>
              <div className="event-category-select-wrap">
                <select
                  id="event-category"
                  className="event-category-select"
                  value={form.category}
                  onChange={(event) =>
                    updateField("category", isEventCategory(event.target.value) ? event.target.value : "")
                  }
                  aria-invalid={Boolean(errors.category)}
                  aria-describedby={errors.category ? "event-category-error" : undefined}
                  required
                >
                  <option value="" disabled>Select category</option>
                  {EVENT_CATEGORIES.map((category) => (
                    <option key={category.value} value={category.value}>{category.label}</option>
                  ))}
                </select>
                <ChevronDown className="event-category-select-icon" size={18} aria-hidden="true" />
              </div>
              {errors.category && <small className="error" id="event-category-error">{errors.category}</small>}
            </label>

            <label className="field">
              <span>Event date <em>Essential</em></span>
              <input
                id="event-date"
                type="date"
                min={getMinimumEventDate()}
                value={form.date}
                onChange={(event) => updateField("date", event.target.value)}
                aria-invalid={Boolean(errors.date)}
                aria-describedby={errors.date ? "event-date-error" : undefined}
              />
              {errors.date && <small className="error" id="event-date-error">{errors.date}</small>}
            </label>

            <label className="field">
              <span>Start time <em>Essential</em></span>
              <input
                id="event-time"
                type="time"
                value={form.time}
                onChange={(event) => updateField("time", event.target.value)}
                aria-invalid={Boolean(errors.time)}
                aria-describedby={errors.time ? "event-time-error" : undefined}
              />
              {errors.time && <small className="error" id="event-time-error">{errors.time}</small>}
            </label>

            <label className="field field-wide">
              <span>Venue <em>Essential</em></span>
              <input
                id="event-venue"
                value={form.venue}
                onChange={(event) => updateField("venue", event.target.value)}
                placeholder="Venue name or address"
                aria-invalid={Boolean(errors.venue)}
                aria-describedby={errors.venue ? "event-venue-error" : undefined}
              />
              {errors.venue && <small className="error" id="event-venue-error">{errors.venue}</small>}
            </label>

            <label className="field field-wide">
              <span>Google Maps location <i>Optional</i></span>
              <div className="link-input">
                <MapPin aria-hidden="true" />
                <input
                  id="event-location"
                  type="url"
                  value={form.locationMapUrl}
                  onChange={(event) => updateField("locationMapUrl", event.target.value)}
                  placeholder="Paste a Google Maps link"
                  aria-invalid={Boolean(errors.locationMapUrl)}
                  aria-describedby={errors.locationMapUrl ? "event-location-error" : "event-location-help"}
                />
              </div>
              {errors.locationMapUrl
                ? <small className="error" id="event-location-error">{errors.locationMapUrl}</small>
                : <small className="field-help" id="event-location-help">Helps buyers find the venue on mobile.</small>}
            </label>

            <label className="field field-wide">
              <span>Description <i>Optional</i></span>
              <textarea
                id="event-description"
                value={form.description}
                onChange={(event) => updateField("description", event.target.value)}
                placeholder="A short note about the event"
                maxLength={180}
              />
              <small className="character-count">{form.description.length}/180</small>
            </label>
            <fieldset className="field field-wide fee-fieldset">
              <legend>Who pays the gateway processing fee?</legend>
              <div className="fee-choice-grid">
                <label className="fee-choice">
                <input
                  type="radio"
                  name="gateway-fee-bearer"
                  value="organizer"
                  checked={form.gatewayFeeBearer === "organizer"}
                  onChange={() => updateField("gatewayFeeBearer", "organizer")}
                />
                  <span className="fee-choice-check" aria-hidden="true"><Check /></span>
                  <span className="fee-choice-copy">
                    <strong>Organizer absorbs the fee</strong>
                    <small>Ticket price stays as listed.</small>
                  </span>
                </label>
                <label className="fee-choice">
                <input
                  type="radio"
                  name="gateway-fee-bearer"
                  value="buyer"
                  checked={form.gatewayFeeBearer === "buyer"}
                  onChange={() => updateField("gatewayFeeBearer", "buyer")}
                />
                  <span className="fee-choice-check" aria-hidden="true"><Check /></span>
                  <span className="fee-choice-copy">
                    <strong>Buyer pays on top</strong>
                    <small>Processing fee is added at checkout.</small>
                  </span>
                </label>
              </div>
              <small className="field-help">
                The exact fee will be shown at checkout once provider pricing is approved and configured.
              </small>
            </fieldset>
          </div>
        </section>

        <section className="form-card">
          <div className="card-heading">
            <span className="section-number">2</span>
            <div><h2>Event media</h2><p>Add a banner and gallery images buyers will see.</p></div>
          </div>

          <div className="field-grid">
            <div className="field field-wide">
              <span>Event banner <i>Optional</i></span>
              <label className="upload-dropzone">
                {uploadingBanner
                  ? <LoaderCircle className="upload-spinner" aria-hidden="true" />
                  : <ImagePlus aria-hidden="true" />}
                <span>{uploadingBanner ? "Uploading banner..." : "Choose event banner"}</span>
                <small>JPEG or PNG, up to 5 MB. Recommended 16:9.</small>
                <input
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png"
                  disabled={uploadingBanner}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadMedia(file, "banner");
                    event.target.value = "";
                  }}
                />
              </label>
              {mediaUploadError && <small className="error" role="alert">{mediaUploadError}</small>}
            </div>

            {form.bannerImageUrl && (
              <div className="media-preview field-wide">
                <img src={form.bannerImageUrl} alt="Event banner preview" />
                <button
                  type="button"
                  className="media-preview-remove"
                  onClick={() => void removeBanner()}
                  aria-label="Remove event banner"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            )}

            <div className="field field-wide">
              <span>Gallery images <i>Optional</i></span>
              <div className="gallery-fields">
                {form.additionalImageUrls.map((url, index) => (
                  <div className="gallery-field" key={index}>
                    {url ? (
                      <div className="gallery-preview">
                        <img src={url} alt={`Event gallery image ${index + 1}`} />
                        <span>Gallery image {index + 1}</span>
                      </div>
                    ) : (
                      <label className="gallery-upload">
                        {uploadingGalleryIndex === index
                          ? <LoaderCircle className="upload-spinner" aria-hidden="true" />
                          : <ImagePlus aria-hidden="true" />}
                        <span>{uploadingGalleryIndex === index ? "Uploading..." : `Choose image ${index + 1}`}</span>
                        <input
                          className="visually-hidden"
                          type="file"
                          accept="image/jpeg,image/png"
                          disabled={uploadingGalleryIndex !== null}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void uploadMedia(file, "gallery", index);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      className="gallery-remove"
                      onClick={() => void removeAdditionalImage(index)}
                      aria-label={`Remove gallery image ${index + 1}`}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
              {form.additionalImageUrls.length < 3 && (
                <button type="button" className="add-media-button" onClick={addAdditionalImage}>
                  <Plus aria-hidden="true" /> Add another image
                </button>
              )}
              <small className="field-help">Upload up to 3 JPEG or PNG images, 5 MB each.</small>
            </div>
          </div>
        </section>

        <section className="form-card">
          <div className="card-heading">
            <span className="section-number">3</span>
            <div><h2>Ticket types</h2><p>Set a name, price, and available number for each type.</p></div>
          </div>

          <div className="tickets">
            {form.tickets.map((ticket, index) => (
              <div className="ticket-row" key={ticket.id}>
                <div className="ticket-row-heading">
                  <h3>Ticket {index + 1}</h3>
                  {form.tickets.length > 1 && (
                    <button type="button" className="remove-button" onClick={() => removeTicket(ticket.id)}>Remove</button>
                  )}
                </div>
                <div className="ticket-fields">
                  <label className="field">
                    <span>Ticket name <em>Essential</em></span>
                    <input
                      id={`ticket-${ticket.id}-name`}
                      value={ticket.name}
                      onChange={(event) => updateTicket(ticket.id, "name", event.target.value)}
                      placeholder="e.g. Regular"
                      aria-invalid={Boolean(errors[`ticket-${ticket.id}-name`])}
                      aria-describedby={errors[`ticket-${ticket.id}-name`] ? `ticket-${ticket.id}-name-error` : undefined}
                    />
                    {errors[`ticket-${ticket.id}-name`] && <small className="error" id={`ticket-${ticket.id}-name-error`}>{errors[`ticket-${ticket.id}-name`]}</small>}
                  </label>
                  <label className="field">
                    <span>Price <em>Essential</em></span>
                    <div className="money-input">
                      <span>UGX</span>
                      <input
                        id={`ticket-${ticket.id}-price`}
                        type="number"
                        min="0"
                        step="1"
                        inputMode="numeric"
                        value={ticket.price}
                        onChange={(event) => updateTicket(ticket.id, "price", event.target.value)}
                        placeholder="0"
                        aria-invalid={Boolean(errors[`ticket-${ticket.id}-price`])}
                        aria-describedby={errors[`ticket-${ticket.id}-price`] ? `ticket-${ticket.id}-price-error` : undefined}
                      />
                    </div>
                    {ticket.price && <small className="field-help">{formatUGX(ticket.price)}</small>}
                    {errors[`ticket-${ticket.id}-price`] && <small className="error" id={`ticket-${ticket.id}-price-error`}>{errors[`ticket-${ticket.id}-price`]}</small>}
                  </label>
                  <label className="field">
                    <span>Capacity <em>Essential</em></span>
                    <input
                      id={`ticket-${ticket.id}-capacity`}
                      type="number"
                      min="1"
                      step="1"
                      inputMode="numeric"
                      value={ticket.capacity}
                      onChange={(event) => updateTicket(ticket.id, "capacity", event.target.value)}
                      placeholder="0"
                      aria-invalid={Boolean(errors[`ticket-${ticket.id}-capacity`])}
                      aria-describedby={errors[`ticket-${ticket.id}-capacity`] ? `ticket-${ticket.id}-capacity-error` : undefined}
                    />
                    {errors[`ticket-${ticket.id}-capacity`] && <small className="error" id={`ticket-${ticket.id}-capacity-error`}>{errors[`ticket-${ticket.id}-capacity`]}</small>}
                  </label>
                </div>
              </div>
            ))}
          </div>

          <button type="button" className="add-button" onClick={addTicket}>
            <span aria-hidden="true">+</span> Add ticket type
          </button>
        </section>

        <div className="sticky-actions">
          <button type="button" className="secondary-button" onClick={saveDraft}>
            {draftStatus === "saved" ? "Local draft saved" : "Save local draft"}
          </button>
          <button type="submit" className="primary-button">Review event</button>
        </div>
      </form>
    </main>
  );
}

