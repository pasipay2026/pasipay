import Link from "next/link";
import { ArrowRight, FileText, KeyRound, LayoutDashboard, TicketCheck, UserRound } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedUser } from "@/lib/auth";
import SignOutButton from "@/features/auth/sign-out-button";
import ProfileEditor from "@/features/auth/profile-editor";
import OfflineAccountCache from "@/components/pwa/offline-account-cache";

const roleLabels = {
  attendee: "Attendee",
  organizer: "Organizer",
  usher: "Usher",
  admin: "Admin",
  chief_admin: "Chief Admin",
} as const;

const workspaceLinks = {
  attendee: { href: "/my-tickets", label: "My Tickets" },
  organizer: { href: "/organizer", label: "Organizer Dashboard" },
  usher: { href: "/usher", label: "Usher Dashboard" },
  admin: { href: "/admin", label: "Admin Dashboard" },
  chief_admin: { href: "/admin", label: "Chief Admin Dashboard" },
} as const;

export default async function ProfilePage() {
  const user = await getAuthenticatedUser();

  if (!user) {
    return (
      <main className="page-shell">
        <section className="public-layout profile-layout">
          <div className="profile-signed-out">
            <div className="profile-signed-out-icon"><UserRound aria-hidden="true" /></div>
            <div>
              <p className="eyebrow">Your PasiPay account</p>
              <h1>Welcome to PasiPay</h1>
              <p>Sign in to manage your tickets, account details, and workspace.</p>
            </div>
            <div className="profile-actions">
              <Link className="primary-button" href="/auth/sign-in">Sign in</Link>
              <Link className="secondary-button" href="/auth/sign-up">Create account</Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const workspace = workspaceLinks[user.role];
  const supabase = await createClient();
  const { data: profile, error } = user.role === "organizer"
    ? await supabase.from("profiles").select("organizer_code").eq("id", user.id).maybeSingle()
    : { data: null, error: null };

  const { data: orders, error: ordersError } = await supabase.rpc("get_my_ticket_orders");
  const ticketCount = ordersError
    ? null
    : orders?.reduce((total, order) => total + order.ticket_count, 0) ?? 0;
  const ticketCountError = Boolean(ordersError);

  return (
    <main className="page-shell profile-page">
      <section className="public-layout profile-layout">
        <OfflineAccountCache
          userId={user.id}
          type="profile"
          value={{
            name: user.name,
            email: user.email,
            phone: user.phone,
            roleLabel: roleLabels[user.role],
            ...(error ? {} : { organizerCode: profile?.organizer_code ?? null }),
            ticketCount: ticketCountError ? null : ticketCount,
          }}
        />
        {!ordersError && (
          <OfflineAccountCache
            userId={user.id}
            type="tickets"
            value={{ orders: orders ?? [] }}
          />
        )}
        <div className="profile-heading">
          <h1>My Profile</h1>
          <p>Manage your account information and access your PasiPay activity.</p>
        </div>

        <section className="profile-hero" aria-label="Your account">
          <div className="profile-hero-account">
            <span className="profile-avatar" aria-hidden="true">
              {user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "PP"}
            </span>
            <div className="profile-hero-copy">
              <h2>{user.name}</h2>
              <p>{user.email}</p>
            </div>
            <p className="profile-hero-role">{roleLabels[user.role]} account</p>
          </div>
        </section>

        <div className="profile-content-grid">
          <section className="profile-section profile-account-section">
            <ProfileEditor name={user.name} email={user.email} phone={user.phone} />
          </section>

          <aside className="profile-section profile-quick-section">
            <div className="profile-section-heading">
              <div>
                <p className="eyebrow">Quick access</p>
                <h2>Account Actions</h2>
              </div>
            </div>
            <div className="profile-action-list">
              <Link className="profile-action-link" href="/my-tickets">
                <span className="profile-action-icon"><TicketCheck aria-hidden="true" /></span>
                <span>My Tickets</span>
                <small>{ticketCountError ? "Count unavailable" : `${ticketCount ?? 0} tickets`}</small>
                <ArrowRight aria-hidden="true" />
              </Link>
              {user.role === "organizer" && (
                <div className="profile-organizer-code">
                  <div>
                    <span>Organizer ID</span>
                    {error ? (
                      <p role="alert">Your Organizer ID could not be loaded.</p>
                    ) : (
                      <code>{profile?.organizer_code ?? "Not available"}</code>
                    )}
                  </div>
                  <p>Share this ID with Ushers so they can request access to your events.</p>
                </div>
              )}
              {user.role !== "attendee" && (
                <Link className="profile-action-link" href={workspace.href}>
                  <span className="profile-action-icon"><LayoutDashboard aria-hidden="true" /></span>
                  <span>{workspace.label}</span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
              <Link className="profile-action-link" href="/help">
                <span className="profile-action-icon"><FileText aria-hidden="true" /></span>
                <span>Help &amp; policies</span>
                <ArrowRight aria-hidden="true" />
              </Link>
            </div>

            <div className="profile-account-settings">
              <p className="eyebrow">Security</p>
              <h2>Account protection</h2>
              {user.mustChangePassword && (
                <Link className="profile-action-link" href="/auth/change-password">
                  <span className="profile-action-icon"><KeyRound aria-hidden="true" /></span>
                  <span>Change password</span>
                  <ArrowRight aria-hidden="true" />
                </Link>
              )}
              <div className="profile-sign-out">
                <SignOutButton />
              </div>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}
