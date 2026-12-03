import Image from "next/image";

export default function UsherDashboardLoading() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Usher dashboard</span>
      </header>
      <section className="usher-dashboard-layout" aria-busy="true" aria-label="Loading Usher dashboard">
        <div className="loading-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton" />
          <div className="skeleton skeleton-short" />
        </div>
      </section>
    </main>
  );
}
