"use client";

import { FormEvent, useState } from "react";
import { Check, Mail, Pencil, Phone, UserRound, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useRouter } from "next/navigation";
import { useToastOnMessage } from "@/components/ui/toast-provider";

type ProfileEditorProps = {
  name: string;
  email: string;
  phone: string | null;
};

export default function ProfileEditor({ name, email, phone }: ProfileEditorProps) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  useToastOnMessage(error, "error");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const formData = new FormData(event.currentTarget);
    const fullName = String(formData.get("name") ?? "").trim();
    const phoneValue = String(formData.get("phone") ?? "").trim();

    if (!fullName) {
      setError("Enter your name.");
      return;
    }
    if (phoneValue && !/^\+[1-9]\d{7,14}$/.test(phoneValue)) {
      setError("Enter the phone number in international format, such as +256700000000.");
      return;
    }

    setSubmitting(true);
    const supabase = createClient();
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      setSubmitting(false);
      setError("Sign in again before editing your profile.");
      return;
    }

    const { error: updateError } = await supabase
      .from("profiles")
      .update({ full_name: fullName, phone_e164: phoneValue || null })
      .eq("id", userData.user.id);

    setSubmitting(false);
    if (updateError) {
      setError("Your profile could not be saved. Try again.");
      return;
    }

    setEditing(false);
    router.refresh();
  }

  return (
    <div className="profile-editor">
      <div className="profile-section-heading profile-editor-heading">
        <div>
          <p className="eyebrow">Account</p>
          <h2>Account Information</h2>
        </div>
        {!editing && (
          <button type="button" className="profile-edit-button" onClick={() => setEditing(true)}>
            <Pencil aria-hidden="true" />
            Edit Profile
          </button>
        )}
      </div>

      {editing ? (
        <form className="profile-edit-form" onSubmit={submit}>
          <div className="profile-edit-fields">
            <label>
              <span>Full Name</span>
              <input name="name" defaultValue={name} required maxLength={120} autoComplete="name" />
            </label>
            <label>
              <span>Email</span>
              <input value={email} readOnly aria-readonly="true" />
              <small>Email is managed through your authentication account.</small>
            </label>
            <label className="profile-edit-phone">
              <span>Phone Number</span>
              <input
                name="phone"
                defaultValue={phone ?? ""}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+256700000000"
              />
            </label>
          </div>
          <div className="profile-edit-actions">
            <button type="button" className="profile-edit-cancel" onClick={() => setEditing(false)} disabled={submitting}>
              <X aria-hidden="true" /> Cancel
            </button>
            <button type="submit" className="profile-edit-save" disabled={submitting}>
              <Check aria-hidden="true" /> {submitting ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
      ) : (
        <div className="profile-account-fields">
          <div className="profile-account-field">
            <span><UserRound aria-hidden="true" /> Full Name</span>
            <strong>{name}</strong>
          </div>
          <div className="profile-account-field">
            <span><Mail aria-hidden="true" /> Email</span>
            <strong>{email}</strong>
            <small>Email is managed through your authentication account.</small>
          </div>
          <div className="profile-account-field">
            <span><Phone aria-hidden="true" /> Phone Number</span>
            <strong>{phone || "Not provided"}</strong>
          </div>
        </div>
      )}
    </div>
  );
}
