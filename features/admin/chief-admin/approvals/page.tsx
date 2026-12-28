import Link from "next/link";
import { BadgeCheck, Landmark } from "lucide-react";
import { redirect } from "next/navigation";
import { ChiefAdminPayouts } from "@/features/admin/chief-admin/payouts/page";
import ChiefAdminKycApprovalsPage from "@/features/admin/chief-admin/kyc-approvals/page";
import { getAuthenticatedUser } from "@/lib/auth";

export default async function ChiefAdminApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "chief_admin") redirect("/admin");

  const { view } = await searchParams;
  const activeView = view === "payouts" ? "payouts" : "kyc";

  return (
    <div className="admin-approvals-page">
      <header className="admin-approvals-heading">
        <div>
          <p className="admin-page-eyebrow">Chief governance</p>
          <h2>Approvals and payouts</h2>
          <p>Review KYC evidence and controlled payout authorizations.</p>
        </div>
        <span className="admin-approvals-security">Two-person control</span>
      </header>
      <nav className="admin-approvals-tabs" aria-label="Approval views">
        <Link
          href="/admin/approvals?view=kyc"
          className="admin-approvals-tab"
          aria-current={activeView === "kyc" ? "page" : undefined}
        >
          <BadgeCheck aria-hidden="true" />
          <span>KYC review</span>
        </Link>
        <Link
          href="/admin/approvals?view=payouts"
          className="admin-approvals-tab"
          aria-current={activeView === "payouts" ? "page" : undefined}
        >
          <Landmark aria-hidden="true" />
          <span>Event payouts</span>
        </Link>
      </nav>
      {activeView === "payouts"
        ? <ChiefAdminPayouts currentUserId={user.id} />
        : <ChiefAdminKycApprovalsPage />}
    </div>
  );
}
