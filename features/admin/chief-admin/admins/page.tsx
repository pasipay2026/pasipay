import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { AdminManagementControls } from "./admin-management-controls";

export default async function ChiefAdminAccountsPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/auth/sign-in");
  if (user.role !== "chief_admin") redirect("/admin");

  const supabase = await createClient();
  const { data: accounts, error } = await supabase
    .from("profiles")
    .select("id, full_name, role, admin_previous_role, created_at")
    .in("role", ["admin", "chief_admin"])
    .order("created_at", { ascending: false });

  return (
    <div className="admin-accounts-page">
      <header className="admin-accounts-heading">
        <div>
          <p className="admin-page-eyebrow">Chief governance</p>
          <h2>Admin accounts</h2>
          <p>Promote registered accounts to Admin or restore their original role. Account access status remains unchanged.</p>
        </div>
        <span className="admin-accounts-security"><ShieldCheck aria-hidden="true" />Privileged access</span>
      </header>
      {error ? (
        <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
          <h2 className="font-extrabold">Admin accounts could not be loaded</h2>
          <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
        </section>
      ) : (
        <AdminManagementControls accounts={accounts ?? []} />
      )}
    </div>
  );
}
