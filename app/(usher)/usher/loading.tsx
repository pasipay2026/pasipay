import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function UsherDashboardLoading() {
  return (
    <section className="loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading Usher dashboard" size="lg" />
    </section>
  );
}
