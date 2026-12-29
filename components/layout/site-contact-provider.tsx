"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { parseSiteContactFields, type SiteContactFields } from "@/lib/site-contacts";

type SiteContactState = {
  status: "loading" | "loaded" | "error";
  contacts: SiteContactFields | null;
  error: string | null;
  replaceContacts: (contacts: SiteContactFields) => void;
};

const SiteContactContext = createContext<SiteContactState | null>(null);

function getResponseData(value: unknown) {
  if (!value || typeof value !== "object" || !("data" in value)) {
    throw new Error("Contact settings response was incomplete.");
  }
  return value.data;
}

export function SiteContactProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SiteContactState["status"]>("loading");
  const [contacts, setContacts] = useState<SiteContactFields | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContacts = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const response = await fetch("/api/v1/site-contacts", { cache: "no-store" });
      if (!response.ok) throw new Error(`Contact settings request failed (${response.status}).`);
      const payload: unknown = await response.json();
      const parsed = parseSiteContactFields(getResponseData(payload));
      if (!parsed.ok) throw new Error("Contact settings response contained invalid values.");
      setContacts(parsed.value);
      setStatus("loaded");
    } catch (loadError) {
      console.error("Could not load public site contact settings.", loadError);
      setContacts(null);
      setError("Contact details are temporarily unavailable.");
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const replaceContacts = useCallback((nextContacts: SiteContactFields) => {
    setContacts(nextContacts);
    setError(null);
    setStatus("loaded");
  }, []);

  return (
    <SiteContactContext.Provider value={{ status, contacts, error, replaceContacts }}>
      {children}
    </SiteContactContext.Provider>
  );
}

export function useSiteContactSettings() {
  const context = useContext(SiteContactContext);
  if (!context) throw new Error("SiteContactProvider is missing from the application layout.");
  return context;
}
