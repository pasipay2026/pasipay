import Image from "next/image";

export default function PublicEventDetailsLoading() {
  return (
    <main className="page-shell">
      <header className="topbar">
        <Image className="brand" src="/pasipay-logo.svg" alt="PasiPay" width={184} height={48} />
        <span className="step">Event</span>
      </header>
      <section className="public-layout" aria-busy="true" aria-label="Loading event details">
        <div className="loading-card">
          <div className="skeleton skeleton-heading" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      </section>
    </main>
  );
}
