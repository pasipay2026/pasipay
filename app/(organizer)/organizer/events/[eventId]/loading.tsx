import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerEventDetailsLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading event details" size="lg" />
    </section>
  );
}
