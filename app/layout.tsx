import type { Metadata } from "next";
import "./globals.css";
import Footer from "@/components/layout/footer";
import ServiceWorkerRegistration from "@/components/pwa/service-worker-registration";
import { SiteContactProvider } from "@/components/layout/site-contact-provider";
import { ToastProvider } from "@/components/ui/toast-provider";

export const metadata: Metadata = {
  title: "PasiPay | Uganda event ticketing",
  description: "Discover public events or set up and manage ticketed events with PasiPay.",
  icons: {
    icon: "/icon.svg",
  },
  appleWebApp: {
    capable: true,
    title: "PasiPay",
    statusBarStyle: "default",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <SiteContactProvider>
          <ToastProvider>
            {children}
            <ServiceWorkerRegistration />
            <Footer />
          </ToastProvider>
        </SiteContactProvider>
      </body>
    </html>
  );
}
