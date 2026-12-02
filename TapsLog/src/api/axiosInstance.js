/**
 * Axios instance — dynamically configured for TapsLog backend
 * Automatically adapts between desktop ('localhost') and mobile Wi-Fi ('192.168.x.x')
 */
import axios from 'axios';
import { useAppStore } from '../store/useAppStore';

// Dynamically match host IP (works on both PC 'localhost' and Mobile Wi-Fi '192.168.x.x')
const getBaseURL = () => {
  if (import.meta.env.VITE_API_URL) {
    return import.meta.env.VITE_API_URL;
  }
  if (typeof window !== 'undefined' && window.location.hostname && window.location.hostname !== 'localhost') {
    return `http://${window.location.hostname}:5000/api`;
  }
  return 'http://localhost:5000/api';
};

const axiosInstance = axios.create({
  baseURL: getBaseURL(),
  timeout: 35000, // 35s to tolerate Render free-tier cold starts
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor — attach auth token if present
axiosInstance.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('tapslog_token') || localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor — normalize errors
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const message = error.response?.data?.message || error.message;

    // Auto-logout on expired/invalid JWT token so users are never stuck on stale sessions
    const lowerMsg = String(message || '').toLowerCase();
    const isTokenExpired =
      status === 401 ||
      (status === 403 && (lowerMsg.includes('token') || lowerMsg.includes('expired') || lowerMsg.includes('invalid')));

    if (isTokenExpired) {
      const store = useAppStore.getState();
      if (store.isAuthenticated || localStorage.getItem('tapslog_token') || localStorage.getItem('token')) {
        store.clearUser();
        store.addToast({
          id: 'session-expired',
          message: 'Your session has expired. Please sign in again.',
          type: 'warning',
        });
      }
      error.errorCode = 'ERROR_401';
      error.friendlyMessage = 'Your session has expired. Please sign in again.';
      return Promise.reject(error);
    }

    // Attach a friendly error code for UI consumption
    if (status === 403) {
      error.errorCode = 'ERROR_403';
      error.friendlyMessage = `Section Mismatch: ${message}`;
    } else if (status === 409) {
      error.errorCode = 'ERROR_409';
      error.friendlyMessage = `Duplicate Tap: ${message}`;
    } else {
      error.errorCode = 'ERROR_UNKNOWN';
      error.friendlyMessage = message || 'An unexpected error occurred.';
    }

    return Promise.reject(error);
  }
);

export default axiosInstance;
