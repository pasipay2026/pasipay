import { Suspense } from "react";
import PublicStoreNavigation from "@/components/layout/public-store-navigation";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import PublicLandingPage from "@/features/events/public/landing-page";

function LandingFallback() {
  return (
    <main className="page-shell landing-shell loading-stage" aria-busy="true">
      <LoadingSpinner label="Loading PasiPay" size="lg" />
    </main>
  );
}

export default function HomePage() {
  return (
    <div className="public-store-layout">
      <PublicStoreNavigation />
      <div className="public-store-content">
        <Suspense fallback={<LandingFallback />}>
          <PublicLandingPage />
        </Suspense>
      </div>
    </div>
  );
}
