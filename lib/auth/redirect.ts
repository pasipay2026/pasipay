export type OperationalRole =
  | "attendee"
  | "chief_admin"
  | "admin"
  | "organizer"
  | "usher";

export function getRedirectPathForRole(role: OperationalRole): string {
  if (role === "chief_admin" || role === "admin") return "/admin";
  if (role === "organizer") return "/organizer";
  if (role === "usher") return "/usher";
  return "/my-tickets";
}

export function getSafeRedirectPathForRole(role: OperationalRole, requestedPath: unknown): string {
  const fallback = getRedirectPathForRole(role);
  if (typeof requestedPath !== "string"
    || !requestedPath.startsWith("/")
    || requestedPath.startsWith("//")
    || requestedPath.includes("\\")) return fallback;

  let pathname: string;
  try {
    const target = new URL(requestedPath, "https://pasipay.invalid");
    if (target.origin !== "https://pasipay.invalid") return fallback;
    pathname = target.pathname;
  } catch {
    return fallback;
  }

  if (pathname === "/profile") return pathname;
  if (pathname.startsWith("/checkout/")) return requestedPath;
  if (role === "attendee"
    && (pathname === "/my-tickets" || pathname === "/events" || pathname.startsWith("/events/")
      || pathname === "/help")) return requestedPath;
  if (role === "organizer" && (pathname === "/organizer" || pathname.startsWith("/organizer/"))) return requestedPath;
  if (role === "usher" && (pathname === "/usher" || pathname.startsWith("/usher/"))) return requestedPath;
  if ((role === "admin" || role === "chief_admin")
    && (pathname === "/admin" || pathname.startsWith("/admin/"))) return requestedPath;
  return fallback;
}
