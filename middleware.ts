import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  return NextResponse.next({ request });
}

export const config = {
  runtime: "experimental-edge",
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
