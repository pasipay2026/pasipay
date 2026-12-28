import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function OrganizerEventsLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading organizer events" size="lg" />
    </section>
  );
}
