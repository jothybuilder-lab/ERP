import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User, UserRole } from '../types';
import { ensureAuthToken, getApiUrl } from '../utils/apiClient';

interface AuthContextType {
  currentUser: User | null;
  loginAs: (role: UserRole, user?: User, token?: string) => Promise<void>;
  logout: () => void;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isSiteEngineer: boolean;
}

const DEFAULT_ADMIN: User = {
  id: 'usr-admin-1',
  email: 'admin@jyothibuilders.com',
  fullName: 'Managing Director (Admin)',
  role: 'ADMIN',
  phone: '+91 94440 00001',
};

const DEFAULT_SITE_ENGINEER: User = {
  id: 'usr-se-1',
  email: 'rajesh.site@jyothibuilders.com',
  fullName: 'R. Rajesh (Lead Site Engineer)',
  role: 'SITE_ENGINEER',
  phone: '+91 98401 22334',
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Starts as null so on every page reload, the user must log in to view the dashboard
  const [currentUser, setCurrentUser] = useState<User | null>(null);

  // Clear stale tokens on fresh reload to ensure authentication gate is enforced
  useEffect(() => {
    localStorage.removeItem('jb_token');
  }, []);

  const loginAs = async (role: UserRole, user?: User, token?: string) => {
    if (token) {
      localStorage.setItem('jb_token', token);
    } else {
      await ensureAuthToken(role);
    }

    if (user) {
      setCurrentUser(user);
    } else if (role === 'ADMIN') {
      setCurrentUser(DEFAULT_ADMIN);
    } else {
      setCurrentUser(DEFAULT_SITE_ENGINEER);
    }
  };


  const logout = () => {
    localStorage.removeItem('jb_token');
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
