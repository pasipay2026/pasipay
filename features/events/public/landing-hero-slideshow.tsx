"use client";

import Image from "next/image";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";

const slides = [
  {
    eyebrow: "Uganda event ticketing",
    title: "Discover events. Make a day of it.",
    description:
      "Explore upcoming events, book securely, and keep your tickets together in one place.",
    image: "/images/modern-music-festival-background.webp",
  },
  {
    eyebrow: "For event organizers",
    title: "Make your next event memorable.",
    description:
      "Build your event page, set up ticket types, and welcome your guests with PasiPay.",
    image: "/images/concert-crowd.webp",
  },
  {
    eyebrow: "Ready for event day",
    title: "Your ticket, ready when you are.",
    description:
      "Book securely, then keep your QR ticket close for a smooth arrival at the entrance.",
    image: "/images/festival-crowd.webp",
  },
] as const;

export default function LandingHeroSlideshow() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const activeSlide = slides[activeIndex];

  useEffect(() => {
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setIsPlaying(true);
    }
  }, []);

  useEffect(() => {
    if (!isPlaying) return;

    const interval = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % slides.length);
    }, 6500);

    return () => window.clearInterval(interval);
  }, [isPlaying]);

  function showSlide(index: number) {
    setActiveIndex((index + slides.length) % slides.length);
    setIsPlaying(false);
  }

  return (
    <>
      <div className="landing-hero-backdrops" aria-hidden="true">
        {slides.map((slide, index) => (
          <Image
            key={slide.image}
            className={`landing-hero-backdrop-image${index === activeIndex ? " landing-hero-backdrop-image-active" : ""}`}
            src={slide.image}
            alt=""
            fill
            priority={index === 0}
            loading={index === 0 ? "eager" : "lazy"}
            sizes="(max-width: 640px) 100vw, 1180px"
          />
        ))}
      </div>

      <div
        className="landing-copy"
        role="group"
        aria-roledescription="slide"
        aria-label={`Slide ${activeIndex + 1} of ${slides.length}: ${activeSlide.title}`}
        onFocusCapture={() => setIsPlaying(false)}
        onMouseEnter={() => setIsPlaying(false)}
      >
        <p className="eyebrow">{activeSlide.eyebrow}</p>
        <h1>{activeSlide.title}</h1>
        <p className="landing-intro">{activeSlide.description}</p>
        <div className="landing-actions">
          <Link className="primary-button" href="/events">Browse events</Link>
          <Link className="secondary-button" href="/organizer/events/new">Create an event</Link>
        </div>

        <div className="landing-carousel-controls" role="group" aria-label="Hero slideshow controls">
          <button
            className="landing-carousel-arrow"
            type="button"
            aria-label="Previous slide"
            onClick={() => showSlide(activeIndex - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <div className="landing-carousel-indicators" role="group" aria-label="Choose a slide">
            {slides.map((slide, index) => (
              <button
                key={slide.image}
                className={`landing-carousel-indicator${index === activeIndex ? " landing-carousel-indicator-active" : ""}`}
                type="button"
                aria-label={`Show slide ${index + 1}: ${slide.eyebrow}`}
                aria-pressed={index === activeIndex}
                onClick={() => showSlide(index)}
              />
            ))}
          </div>
          <button
            className="landing-carousel-arrow"
            type="button"
            aria-label="Next slide"
            onClick={() => showSlide(activeIndex + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
          <button
            className="landing-carousel-toggle"
            type="button"
            aria-label={isPlaying ? "Pause slideshow" : "Play slideshow"}
            onClick={() => setIsPlaying((playing) => !playing)}
          >
            {isPlaying ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </button>
        </div>
      </div>
    </>
  );
}
