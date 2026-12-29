"use client";

import { useEffect, useState } from "react";
import { Download, Share } from "lucide-react";
import { createBrandedQrDataUrl } from "@/services/qr";
import { convertSvgQrToPngDataUrl } from "@/services/qr-png";
import { useToastOnMessage } from "@/components/ui/toast-provider";

export default function EventShareQr({
  eventId,
  eventName,
  eventDate,
  eventVenue,
  showWhatsApp = false,
}: {
  eventId: string;
  eventName?: string;
  eventDate?: string;
  eventVenue?: string;
  showWhatsApp?: boolean;
}) {
  const [eventUrl, setEventUrl] = useState("");
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [error, setError] = useState("");
  useToastOnMessage(error, "error");

  useEffect(() => {
    let current = true;
    const url = new URL(`/events/${encodeURIComponent(eventId)}`, window.location.origin).toString();
    setEventUrl(url);
    setQrDataUrl("");
    setError("");
    createBrandedQrDataUrl(url)
      .then((svgDataUrl) => convertSvgQrToPngDataUrl(svgDataUrl))
      .then((dataUrl) => {
        if (current) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (current) setError("The event QR code could not be generated. Refresh the page to try again.");
      });

    return () => {
      current = false;
    };
  }, [eventId]);

  const whatsappMessage = eventUrl
    ? [
      eventName ? `\u{1F389} ${eventName}` : "\u{1F389} Discover this event on PasiPay",
      eventDate ? `\u{1F4C5} ${eventDate}` : "",
      eventVenue ? `\u{1F4CD} ${eventVenue}` : "",
      "",
      "\u{1F39F}\uFE0F Buy your ticket on PasiPay.",
      "Click the link below \u{1F447}",
      eventUrl,
    ].filter((line) => line.length > 0).join("\n")
    : "";
  const whatsappUrl = whatsappMessage
    ? `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappMessage)}`
    : "";

  return (
    <section className="event-share-qr-card" aria-labelledby="event-share-qr-heading">
      <div className="event-share-qr-copy">
        <p className="eyebrow">Share event</p>
        <h2 id="event-share-qr-heading">Event QR code</h2>
        <p>
          Scan to open the public event page and view its details and available tickets.
        </p>
        {eventUrl && <code className="event-share-qr-url">{eventUrl}</code>}
      </div>
      <div className="event-share-qr-preview">
        {qrDataUrl ? (
          <img src={qrDataUrl} alt={`QR code for ${eventName ?? "this event"}`} />
        ) : error ? (
          <p>QR preview unavailable.</p>
        ) : (
          <p role="status">Generating event QR code…</p>
        )}
      </div>
      <div className={`event-share-qr-actions${showWhatsApp ? " event-share-qr-actions-with-whatsapp" : ""}`}>
        {qrDataUrl && (
          <a
            className="secondary-button event-share-qr-download"
            href={qrDataUrl}
            download={`pasipay-event-${eventId}-qr.png`}
            aria-label="Download event QR code as PNG"
            title="Download event QR code as PNG"
          >
            <Download aria-hidden="true" />
            <span>Download</span>
          </a>
        )}
        {showWhatsApp && whatsappUrl && (
          <a
            className="event-share-whatsapp"
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Share aria-hidden="true" />
            <span>Share</span>
          </a>
        )}
      </div>
    </section>
  );
}
