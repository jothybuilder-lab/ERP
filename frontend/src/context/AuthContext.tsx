// @refresh reset
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, UserRole } from '../types';
import { ensureAuthToken, getApiUrl, parseTokenRole } from '../utils/apiClient';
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

const DEFAULT_ADMIN: User = {
  id: 'usr-admin-1',
  email: 'admin@jothybuilder.com',
  fullName: 'Managing Director (Admin)',
  role: 'ADMIN',
  phone: '+91 94440 00001',
};

const DEFAULT_SITE_ENGINEER: User = {
  id: 'usr-se-1',
  email: 'rajesh.site@jothybuilder.com',
  fullName: 'R. Rajesh (Lead Site Engineer)',
  role: 'SITE_ENGINEER',
  phone: '+91 98401 22334',
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  // True while we are checking localStorage + /api/auth/me – prevents premature redirect to /login
  const [isRestoringSession, setIsRestoringSession] = useState(true);

  // On mount: attempt to restore a previous authenticated session from localStorage
  useEffect(() => {
    const restoreSession = async () => {
      const savedToken = localStorage.getItem('jb_token');
      const savedRole = localStorage.getItem('jb_role') as UserRole | null;

      if (savedToken && savedRole) {
        try {
          const res = await fetch(getApiUrl('/api/auth/me'), {
            headers: { Authorization: `Bearer ${savedToken}` },
            credentials: 'include',
          });
          if (res.ok) {
            const json = await res.json();
            if (json.success && json.data?.user) {
              const u = json.data.user;
              setCurrentUser({
                id: u.id,
                email: u.email,
                fullName: u.fullName,
                role: u.role,
                phone: u.phone,
              });
              // Pre-warm cache so navigating to any page is instant
              prefetchEssentialData(u.role as UserRole);
            } else {
              localStorage.removeItem('jb_token');
              localStorage.removeItem('jb_role');
            }
          } else {
            localStorage.removeItem('jb_token');
            localStorage.removeItem('jb_role');
          }
        } catch {
          // Network down or backend not started yet – clear tokens and go to login
          localStorage.removeItem('jb_token');
          localStorage.removeItem('jb_role');
        }
      }

      setIsRestoringSession(false);
    };

    restoreSession();
  }, []);

  const loginAs = async (role: UserRole, user?: User, token?: string) => {
    // Purge previous user cache to guarantee role-based cache isolation
    purgeAppCache();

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

    if (user) {
      setCurrentUser(user);
    } else if (role === 'ADMIN') {
      setCurrentUser(DEFAULT_ADMIN);
    } else {
      setCurrentUser(DEFAULT_SITE_ENGINEER);
    }

    // Pre-warm and pre-populate essential shared data cache for instant navigation
    prefetchEssentialData(role);
  };

  const logout = () => {
    // Purge cached data on sign out so no sensitive financial or field records persist
    purgeAppCache();

    localStorage.removeItem('jb_token');
    localStorage.removeItem('jb_role');
    try {
      fetch(getApiUrl('/api/auth/logout'), { method: 'POST', credentials: 'include' });
    } catch {
      // ignore
    }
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
