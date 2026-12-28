import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerEventUshersLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading Usher management" size="lg" />
    </section>
  );
}
