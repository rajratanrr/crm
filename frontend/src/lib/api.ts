import axios from 'axios';

const api = axios.create({
  baseURL: (() => {
    let raw = import.meta.env.VITE_API_URL;
    if (!raw) {
      if (typeof window !== 'undefined' && window.location.hostname.includes('onrender.com')) {
        raw = 'https://studio-crm-backend-4ybn.onrender.com/api';
      } else if (import.meta.env.PROD) {
        raw = 'https://studio-crm-backend-4ybn.onrender.com/api';
      } else {
        raw = 'http://localhost:5001/api';
      }
    }
    if (!raw.startsWith('http')) return raw;
    return raw.endsWith('/api') ? raw : `${raw.replace(/\/$/, '')}/api`;
  })(),
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const token = localStorage.getItem('token');
    const isLoginRequest = error.config?.url?.includes('/auth/login');
    // A delayed response from an old login must not sign out a newer session.
    if (
      error.response?.status === 401 &&
      !isLoginRequest &&
      token &&
      error.config?.headers?.Authorization === `Bearer ${token}`
    ) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      const isAlreadyOnLoginPage = typeof window !== 'undefined' && window.location.pathname === '/login';
      if (!isAlreadyOnLoginPage) {
        window.location.replace('/login');
      }
    }
    return Promise.reject(error);
  }
);

export default api;
