import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const isSignup = request.nextUrl.searchParams.get("signup") === "1";
  const requestedPath = request.nextUrl.searchParams.get("next") ?? "/organizer";
  const safePath = requestedPath.startsWith("/") && !requestedPath.startsWith("//")
    ? requestedPath
    : "/organizer";

  if (!code) {
    return NextResponse.redirect(new URL("/auth/sign-in?error=confirmation", request.url));
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    return NextResponse.redirect(new URL("/auth/sign-in?error=confirmation", request.url));
  }

  if (isSignup) {
    const confirmedUrl = new URL("/auth/registration-confirmed", request.url);
    confirmedUrl.searchParams.set("next", safePath);
    return NextResponse.redirect(confirmedUrl);
  }

  return NextResponse.redirect(new URL(safePath, request.url));
}
