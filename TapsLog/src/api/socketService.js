/**
 * Socket.IO client singleton for TapsLog real-time events
 */
import { io } from 'socket.io-client';

const getSocketURL = () => {
  if (import.meta.env.VITE_SOCKET_URL) {
    return import.meta.env.VITE_SOCKET_URL;
  }
  if (typeof window !== 'undefined' && window.location.hostname && window.location.hostname !== 'localhost') {
    return `http://${window.location.hostname}:5000`;
  }
  return 'http://localhost:5000';
};
const SOCKET_URL = getSocketURL();

let socket = null;

/**
 * Get or create the socket connection
 * @returns {import('socket.io-client').Socket}
 */
export function getSocket() {
  if (!socket) {
    socket = io(SOCKET_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
      autoConnect: false,
    });
  }
  return socket;
}

/**
 * Connect to the socket server
 */
export function connectSocket() {
  const s = getSocket();
  if (!s.connected) s.connect();
  return s;
}

/**
 * Disconnect the socket
 */
export function disconnectSocket() {
  if (socket?.connected) {
    socket.disconnect();
  }
}

/**
 * Join a session room to receive live tap events
 * @param {string} sessionId
 */
export function joinSessionRoom(sessionId) {
  const s = getSocket();
  s.emit('join_session', { session_id: sessionId });
}

/**
 * Leave a session room
 * @param {string} sessionId
 */
export function leaveSessionRoom(sessionId) {
  const s = getSocket();
  s.emit('leave_session', { session_id: sessionId });
}
