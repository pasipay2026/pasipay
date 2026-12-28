import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function PublicEventsLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading active events" size="lg" />
    </section>
  );
}
