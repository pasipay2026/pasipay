import Image from "next/image";

export default function OrganizerEventsLoading() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Organizer events</span>
      </header>
      <section className="organizer-layout" aria-busy="true" aria-label="Loading organizer events">
        <div className="loading-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton skeleton-short" />
        </div>
      </section>
    </main>
  );
}
