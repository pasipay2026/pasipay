import { SiteContactSettingsForm } from "./site-contact-settings-form";

export default function SiteContactSettingsPage() {
  return (
    <section>
      <header>
        <p className="admin-page-eyebrow">Public site</p>
        <h2 className="text-2xl font-extrabold tracking-tight text-[#171717]">Contact details</h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#5A5A5A]">
          Update the support email, WhatsApp number, and social profiles shown on the help page and in the footer.
          Both Admin and Chief Admin accounts can edit these details.
        </p>
      </header>
      <SiteContactSettingsForm />
    </section>
  );
}
