import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function AttendeeCheckoutLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading attendee checkout" size="lg" />
    </section>
  );
}
