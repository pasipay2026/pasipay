"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { AuthUser, OperationalRole } from "@/lib/auth";
import { getApiData } from "@/lib/api/client";

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      const response = await fetch("/api/v1/auth/session", { cache: "no-store" });
      const responseBody: unknown = await response.json();
      const data = getApiData(responseBody);
      if (
        response.ok &&
        data &&
        typeof data === "object" &&
        "user" in data
      ) {
        setUser((data as { user: AuthUser | null }).user);
      } else {
        setUser(null);
      }
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
  }

  useEffect(() => {
    void refresh();
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, refresh, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider.");
  }
  return context;
}

export function useRequiredRole(role: OperationalRole) {
  const { user, loading } = useAuth();
  return {
    loading,
    allowed:
      !loading &&
      (role === "chief_admin"
        ? user?.role === "chief_admin"
        : role === "admin"
          ? user?.role === "admin" || user?.role === "chief_admin"
          : user?.role === role),
  };
}
