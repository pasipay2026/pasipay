import Image from "next/image";

export default function OrganizerEventDetailsLoading() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event details</span>
      </header>
      <section className="organizer-layout" aria-busy="true" aria-label="Loading event details">
        <div className="loading-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      </section>
    </main>
  );
}
