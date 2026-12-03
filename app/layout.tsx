import type { Metadata } from "next";
import "./globals.css";
import Footer from "@/components/layout/footer";
import { AuthProvider } from "@/components/layout/auth-provider";

export const metadata: Metadata = {
  title: "PasiPay | Uganda event ticketing",
  description: "Discover public events or set up and manage ticketed events with PasiPay.",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          {children}
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}
