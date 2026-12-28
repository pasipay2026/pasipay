import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerWithdrawalsLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Redirecting to payout settings" size="lg" />
    </section>
  );
}
