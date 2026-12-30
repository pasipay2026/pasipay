const offlineWorkspaceRoutes = [
  { path: "/admin", label: "Admin" },
  { path: "/chief-admin", label: "Chief Admin" },
  { path: "/organizer", label: "Organizer" },
  { path: "/usher", label: "Usher" },
] as const;

export function getOfflineWorkspaceLabel(pathname: string): string | null {
  return offlineWorkspaceRoutes.find(({ path }) => (
    pathname === path || pathname.startsWith(`${path}/`)
  ))?.label ?? null;
}

export function isPublicEventDetailPath(pathname: string): boolean {
  return /^\/events\/[^/]+$/.test(pathname);
}
