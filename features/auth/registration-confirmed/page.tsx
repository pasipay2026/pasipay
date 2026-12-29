import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

type Props = {
  searchParams: Promise<{ next?: string }>;
};

export default async function RegistrationConfirmedPage({ searchParams }: Props) {
  const { next } = await searchParams;
  const continueTo = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\")
    ? next
    : "/my-tickets";
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();

  if (error) {
    throw new Error("Email confirmation status could not be verified.", { cause: error });
  }
  if (!user?.email || !user.email_confirmed_at) {
    redirect("/auth/sign-in");
  }

  return (
    <main className="min-h-[calc(100vh-150px)] bg-[#F7F7F5] px-5 py-12">
      <section className="mx-auto max-w-md rounded-xl border border-[#E4E4E1] bg-white p-6 text-center sm:p-8">
        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#187A45]">Account status</p>
        <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Email confirmed</h1>
        <p className="mt-3 text-sm leading-6 text-[#5A5A5A]">
          The PasiPay account for <strong className="text-[#171717]">{user.email}</strong> is confirmed and ready.
        </p>
        <Link
          className="mt-6 inline-flex w-full justify-center rounded-md bg-[#E87524] px-4 py-3 text-sm font-extrabold text-white hover:bg-[#C95712]"
          href={continueTo}
        >
          Continue to PasiPay
        </Link>
      </section>
    </main>
  );
}
