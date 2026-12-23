import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import api from './api';

interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
}
interface AuthContextType {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string, code?: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === 'token') window.location.reload();
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  useEffect(() => {
    let current = true;
    const loadUser = async () => {
      if (token) {
        try {
          const { data } = await api.get('/auth/me');
          if (current) {
            setUser(data.data);
            localStorage.setItem('user', JSON.stringify(data.data));
          }
        } catch {
          if (!current) return;
          setUser(null);
          setToken(null);
          localStorage.removeItem('token');
          localStorage.removeItem('user');
        }
      }
      if (current) setIsLoading(false);
    };
    loadUser();
    return () => {
      current = false;
    };
  }, [token]);

  const login = async (email: string, password: string, code?: string) => {
    const { data } = await api.post('/auth/login', { email, password, code });
    setToken(data.data.token);
    setUser(data.data.user);
    localStorage.setItem('token', data.data.token);
    localStorage.setItem('user', JSON.stringify(data.data.user));
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {}, { timeout: 3000 });
    } catch {
      /* clear this device even offline */
    }
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.replace('/login');
  };

  return (
    <AuthContext.Provider value={{ user, token, isAuthenticated: !!user, isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
