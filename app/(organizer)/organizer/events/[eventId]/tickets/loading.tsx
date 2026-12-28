import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerEventTicketsLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading ticket records" size="lg" />
    </section>
  );
}
