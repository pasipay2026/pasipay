import Image from "next/image";

export default function OrganizerEventUshersLoading() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Usher management</span>
      </header>
      <section className="organizer-layout" aria-busy="true" aria-label="Loading Usher management">
        <div className="loading-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton" />
          <div className="skeleton skeleton-short" />
        </div>
      </section>
    </main>
  );
}
