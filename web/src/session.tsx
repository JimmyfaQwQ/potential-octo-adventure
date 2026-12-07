import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "./api";

/**
 * Who is signed in. The session itself is an HttpOnly cookie the page cannot
 * read, so the page asks the backend once when it loads and again after
 * signing in or out.
 */

export type Session = { state: "loading" } | { state: "signed-out" } | { state: "signed-in"; email: string };

interface SessionContext {
  session: Session;
  /** Ask the backend again. Call after the sign-in code is accepted. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Context = createContext<SessionContext | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>({ state: "loading" });

  const refresh = useCallback(async () => {
    try {
      const response = await api.auth.me.$get();
      if (response.ok) {
        const { email } = await response.json();
        setSession(email ? { state: "signed-in", email } : { state: "signed-out" });
        return;
      }
    } catch {
      // Offline or the backend is down: treat as signed out, the pages that
      // need the backend say so themselves.
    }
    setSession({ state: "signed-out" });
  }, []);

  const signOut = useCallback(async () => {
    await api.auth.signout.$post().catch(() => undefined);
    setSession({ state: "signed-out" });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const value = useMemo(() => ({ session, refresh, signOut }), [session, refresh, signOut]);
  return <Context value={value}>{children}</Context>;
}

export function useSession(): SessionContext {
  const context = useContext(Context);
  if (!context) throw new Error("useSession is used outside SessionProvider.");
  return context;
}
