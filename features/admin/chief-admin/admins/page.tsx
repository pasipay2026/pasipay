import { createClient } from "@/lib/supabase/server";
import { AdminManagementControls } from "./admin-management-controls";

export default async function ChiefAdminAccountsPage() {
  const supabase = await createClient();
  const { data: accounts, error } = await supabase
    .from("profiles")
    .select("id, full_name, status, created_at")
    .eq("role", "admin")
    .order("created_at", { ascending: false });

  return (
    <main className="min-h-screen bg-[#F7F7F5] px-5 py-8 text-[#171717] sm:px-6">
      <section className="mx-auto max-w-[1080px] space-y-6">
        <header>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#187A45]">Chief governance</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Admin account management</h1>
          <p className="mt-2 text-sm text-[#5A5A5A]">Create audited Admin invitations and update account roles or access status.</p>
        </header>
        {error ? (
          <section className="rounded-xl border border-[#E4E4E1] bg-white p-5" role="alert">
            <h2 className="font-extrabold">Admin accounts could not be loaded</h2>
            <p className="mt-2 text-sm text-[#5A5A5A]">Refresh the page to retry.</p>
          </section>
        ) : (
          <AdminManagementControls accounts={accounts ?? []} />
        )}
      </section>
    </main>
  );
}
