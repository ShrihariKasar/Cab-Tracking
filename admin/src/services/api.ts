import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || '/api';

export const adminApi = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

adminApi.interceptors.request.use((config) => {
  const token = localStorage.getItem('fp_admin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload?.role === 'MASTER_ADMIN' && (config.method || 'get').toLowerCase() !== 'get') {
        return Promise.reject({ response: { data: { message: 'Master Admin has read-only access' } } });
      }
    } catch {
      // ignore malformed token
    }
  }
  return config;
});
