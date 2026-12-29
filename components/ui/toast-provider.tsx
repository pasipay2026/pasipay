"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, X } from "lucide-react";

type ToastTone = "success" | "error";
type ToastMessage = {
  id: number;
  message: string;
  tone: ToastTone;
};

const ToastContext = createContext<((message: string, tone?: ToastTone) => void) | null>(null);

export function ToastProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const nextId = useRef(0);

  const showToast = useCallback((message: string, tone: ToastTone = "success") => {
    nextId.current += 1;
    setToast({ id: nextId.current, message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  return (
    <ToastContext.Provider value={showToast}>
      {children}
      {toast && (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          aria-live={toast.tone === "error" ? "assertive" : "polite"}
          className={`fixed right-4 top-4 z-[200] flex w-[calc(100vw-2rem)] max-w-md items-start gap-3 rounded-xl border p-4 shadow-xl ${
            toast.tone === "error"
              ? "border-[#F0C4C0] bg-white text-[#B42318]"
              : "border-[#B8D9C3] bg-white text-[#187A45]"
          }`}
        >
          {toast.tone === "error" ? (
            <CircleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          ) : (
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          )}
          <p className="flex-1 text-sm leading-5">{toast.message}</p>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => setToast(null)}
            className="rounded p-1 text-[#5A5A5A] hover:bg-[#F7F7F5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E87524]"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const showToast = useContext(ToastContext);
  if (!showToast) {
    throw new Error("useToast must be used within a ToastProvider.");
  }
  return showToast;
}

export function useToastOnMessage(message: string, tone: ToastTone = "success") {
  const showToast = useToast();

  useEffect(() => {
    if (message) showToast(message, tone);
  }, [message, showToast, tone]);
}
