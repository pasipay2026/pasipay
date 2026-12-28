import type { NextConfig } from "next";

function getSupabaseRemotePattern() {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl) return null;

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid absolute URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must use HTTP or HTTPS.");
  }
  const protocol: "https" | "http" = url.protocol === "https:" ? "https" : "http";
  return {
    protocol,
    hostname: url.hostname,
    port: url.port || undefined,
    pathname: "/storage/v1/object/public/event-media/**",
  };
}

const supabaseRemotePattern = getSupabaseRemotePattern();

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  images: {
    unoptimized: true,
    remotePatterns: supabaseRemotePattern ? [supabaseRemotePattern] : [],
  },
  async rewrites() {
    return [{
      source: "/pesapal/ipn",
      destination: "/api/v1/webhooks/pesapal",
    }];
  },
};

export default nextConfig;
