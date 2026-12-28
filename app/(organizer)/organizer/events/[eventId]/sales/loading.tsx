import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerEventSalesLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading transactions" size="lg" />
    </section>
  );
}
