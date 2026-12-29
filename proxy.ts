import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  return NextResponse.next({ request });
}

export const config = {
  matcher: [
    "/organizer/:path*",
    "/usher/:path*",
    "/admin/:path*",
    "/chief-admin/:path*",
    "/my-tickets/:path*",
    "/profile/:path*",
    "/checkout/:path*",
    "/auth/change-password",
  ],
};
