// @refresh reset
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, UserRole } from '../types';
import { authHeaders, ensureAuthToken, getApiUrl, parseTokenRole, resetSessionGuard, setUnauthorizedHandler } from '../utils/apiClient';
import { restoreStoredSession } from '../utils/sessionPolicy';
import { purgeAppCache } from '../lib/queryClient';
import { prefetchEssentialData } from '../hooks/useQueries';

interface AuthContextType {
  currentUser: User | null;
  loginAs: (role: UserRole, user?: User, token?: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSiteEngineer: boolean;
  isRestoringSession: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  // True while we are checking localStorage + /api/auth/me – prevents premature redirect to /login
  const [isRestoringSession, setIsRestoringSession] = useState(true);

  // On mount: restore a previous session. ONLY a genuine 401 (or a token that has itself expired) ends the session.
  // Network errors, timeouts, 5xx and Render/Neon cold starts keep the stored token and the user stays signed in.
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      const outcome = await restoreStoredSession({
        token: localStorage.getItem('jb_token'),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        fetchMe: async (token) => {
          const res = await fetch(getApiUrl('/api/auth/me'), {
            headers: { Authorization: `Bearer ${token}` },
            credentials: 'include',
          });
          if (!res.ok) return { status: res.status };
          const json = await res.json().catch(() => null);
          const u = json?.success ? json.data?.user : null;
          // A 200 without a user is a server fault, not an invalid session.
          return u
            ? { status: res.status, user: { id: u.id, email: u.email, fullName: u.fullName, role: u.role, phone: u.phone } }
            : { status: 500 };
        },
      });
      if (cancelled) return;

      if (outcome.kind === 'user' || outcome.kind === 'provisional') {
        setCurrentUser(outcome.user);
        localStorage.setItem('jb_role', outcome.user.role);
        if (outcome.kind === 'user') prefetchEssentialData(outcome.user.role as UserRole);
      } else if (outcome.kind === 'cleared') {
        localStorage.removeItem('jb_token');
        localStorage.removeItem('jb_role');
      }
      setIsRestoringSession(false);
    };

    run();
    return () => {
      cancelled = true;
    };
  }, []);

  // A genuine 401 on any API call ends the session once; the routes then redirect to /login.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      purgeAppCache();
      setCurrentUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const loginAs = async (role: UserRole, user?: User, token?: string) => {
    // Purge previous user cache to guarantee role-based cache isolation
    purgeAppCache();
    resetSessionGuard();

    // Clear stale token of opposite role first to prevent permission mismatches
    const existingToken = localStorage.getItem('jb_token');
    const existingRole = existingToken ? parseTokenRole(existingToken) : null;
    if (existingRole && existingRole !== role) {
      localStorage.removeItem('jb_token');
    }

    localStorage.setItem('jb_role', role);
    if (token) {
      localStorage.setItem('jb_token', token);
    } else {
      // No implicit sign-in: without a server-issued token the user is not authenticated.
      await ensureAuthToken(role);
    }

    // The signed-in identity always comes from the server's login response - there is no built-in demo user.
    if (!user) throw new Error('Sign-in did not return a user.');
    setCurrentUser(user);

    // Pre-warm and pre-populate essential shared data cache for instant navigation
    prefetchEssentialData(role);
  };

  const logout = () => {
    // Purge cached data on sign out so no sensitive financial or field records persist
    purgeAppCache();

    // Tell the server (with the token, so the sign-out is audited) before the token is dropped.
    const headers = authHeaders();
    localStorage.removeItem('jb_token');
    localStorage.removeItem('jb_role');
    fetch(getApiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include', headers }).catch(() => undefined);
    setCurrentUser(null);
  };

  const isAuthenticated = currentUser !== null;
  const isAdmin = currentUser?.role === 'ADMIN';
  const isSiteEngineer = currentUser?.role === 'SITE_ENGINEER';

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        loginAs,
        logout,
        isAuthenticated,
        isAdmin,
        isSiteEngineer,
        isRestoringSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
