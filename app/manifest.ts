import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PasiPay | Uganda event ticketing",
    short_name: "PasiPay",
    description: "Discover events and keep your tickets ready with PasiPay.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#E87524",
    icons: [
      {
        src: "/pasipay-icon-192.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/pasipay-icon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/pasipay-icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/pasipay-icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
    screenshots: [
      {
        src: "/pwa-home-wide.png",
        sizes: "1440x900",
        type: "image/png",
        form_factor: "wide",
        label: "PasiPay home",
      },
      {
        src: "/pwa-events-narrow.png",
        sizes: "390x844",
        type: "image/png",
        form_factor: "narrow",
        label: "Browse events on PasiPay",
      },
    ],
  };
}
