/**
 * Zustand global store for TapsLog
 * Manages: auth state, active session, live attendance feed, toasts, role-based navigation views
 */
import { create } from 'zustand';


export const useAppStore = create((set, get) => ({
  // ─── Auth / User ──────────────────────────────────────────────────────────
  user: null, // { id, name, role: 'teacher'|'student', student_id?, faculty_id?, program?, card_uid?, email }
  isAuthenticated: false,

  setUser: (user) => set({ user, isAuthenticated: !!user }),
  clearUser: () => {
    localStorage.removeItem('tapslog_user');
    localStorage.removeItem('tapslog_token');
    localStorage.removeItem('token');
    localStorage.removeItem('tapslog_active_session');
    localStorage.removeItem('tapslog_session_status');
    set({
      user: null,
      isAuthenticated: false,
      currentView: 'dashboard',
      studentView: 'livetime',
      activeSession: null,
      sessionStatus: 'IDLE',
      notifications: [],
    });
  },

  // ─── Navigation Views ─────────────────────────────────────────────────────
  // Teacher Desktop Views: 'dashboard' | 'livestream' | 'schedule' | 'students' | 'settings'
  currentView: 'dashboard',
  setCurrentView: (view) => set({ currentView: view }),

  // Student Views: 'livetime' | 'schedule' | 'account' | 'settings'
  studentView: 'livetime',
  setStudentView: (view) => set({ studentView: view }),

  // ─── Student Directory & Rosters ──────────────────────────────────────────
  enrolledStudents: [],
  addEnrolledStudent: (student) =>
    set((state) => ({ enrolledStudents: [student, ...state.enrolledStudents] })),

  // ─── Student Personal Tap Status ──────────────────────────────────────────
  studentAttendanceToday: null, // { status: 'PRESENT'|'LATE'|null, time_in: ISO, session_name: string }
  setStudentAttendanceToday: (attendance) => set({ studentAttendanceToday: attendance }),

  // ─── Session State ────────────────────────────────────────────────────────
  activeSession: (() => {
    try {
      const saved = localStorage.getItem('tapslog_active_session');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  })(),
  sessionStatus: (() => {
    try {
      const savedSession = localStorage.getItem('tapslog_active_session');
      if (savedSession) {
        return localStorage.getItem('tapslog_session_status') || 'ACTIVE';
      }
      return 'IDLE';
    } catch {
      return 'IDLE';
    }
  })(),

  setActiveSession: (session) => {
    try {
      if (session) {
        localStorage.setItem('tapslog_active_session', JSON.stringify(session));
        localStorage.setItem('tapslog_session_status', session.status || 'ACTIVE');
      } else {
        localStorage.removeItem('tapslog_active_session');
        localStorage.setItem('tapslog_session_status', 'IDLE');
      }
    } catch (e) {
      console.warn('[Session Storage]:', e);
    }
    return set((state) => ({
      activeSession: session,
      sessionStatus: session
        ? (session.status === 'ACTIVE' || session.status === 'CLOSED'
            ? session.status
            : state.sessionStatus !== 'ACTIVE' ? (session.status || 'IDLE') : state.sessionStatus)
        : 'IDLE',
    }));
  },

  setSessionStatus: (status) => {
    try {
      localStorage.setItem('tapslog_session_status', status);
      if (status === 'CLOSED' || status === 'IDLE') {
        localStorage.removeItem('tapslog_active_session');
      }
    } catch (e) {
      console.warn('[Session Status Storage]:', e);
    }
    return set({ sessionStatus: status });
  },

  // ─── Schedule ─────────────────────────────────────────────────────────────
  currentClass: null,
  nextClass: null,
  allSchedules: [],

  setSchedule: ({ current_class, next_class, all_schedules }) =>
    set({
      currentClass: current_class,
      nextClass: next_class,
      allSchedules: all_schedules,
    }),

  // ─── Live Attendance Feed ─────────────────────────────────────────────────
  attendanceFeed: [], // Array of scan events (most recent first)
  lastScan: null, // The most recent scan result (drives tap feedback)

  addScanEvent: (event) =>
    set((state) => {
      // If this scan belongs to the current logged-in student, update their today state
      if (
        state.user?.role === 'student' &&
        (event.student === state.user.name || event.card_uid === state.user.card_uid)
      ) {
        state.studentAttendanceToday = {
          status: event.status || 'PRESENT',
          time_in: event.scanned_at || new Date().toISOString(),
          session_name: state.activeSession?.subject || 'Current Class',
        };
      }

      return {
        attendanceFeed: [event, ...state.attendanceFeed].slice(0, 250),
        lastScan: event,
        studentAttendanceToday: state.studentAttendanceToday,
      };
    }),

  clearFeed: () => set({ attendanceFeed: [], lastScan: null }),

  // ─── Toast Notifications ──────────────────────────────────────────────────
  toasts: [],

  addToast: ({ id, message, type = 'info', duration = 4000 }) => {
    const state = useAppStore.getState();
    if (state.toasts.some((t) => t.message === message && t.type === type)) {
      return;
    }
    const toastId = id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({
      toasts: [...s.toasts, { id: toastId, message, type, duration }],
    }));
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== toastId),
      }));
    }, duration);
  },

  removeToast: (id) =>
    set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

  notifications: [],
  addNotification: ({ id, message, type = 'info', createdAt = new Date().toISOString() }) =>
    set((state) => {
      if (id && state.notifications.some((notification) => notification.id === id)) return state;

      const notificationId = id || `notification-${Date.now()}`;
      return {
        notifications: [
          { id: notificationId, message, type, createdAt, read: false },
          ...state.notifications,
        ].slice(0, 50),
      };
    }),
  addAttendanceNotification: (event) => {
    const user = get().user;
    const studentName = event.student || event.student_name || 'A student';
    const status = (event.status || event.action || 'updated').toString().toLowerCase().replaceAll('_', ' ');
    const belongsToStudent = user?.role === 'student' && (
      event.student === user.name || event.card_uid === user.card_uid
    );

    if (user?.role === 'teacher') {
      get().addNotification({
        id: event.event_id || event.id,
        message: `${studentName} — ${status}`,
        type: status.includes('late') ? 'warning' : 'success',
        createdAt: event.scanned_at || new Date().toISOString(),
      });
    } else if (belongsToStudent) {
      get().addNotification({
        id: event.event_id || event.id,
        message: `Your attendance was marked ${status}`,
        type: status.includes('late') ? 'warning' : 'success',
        createdAt: event.scanned_at || new Date().toISOString(),
      });
    }
  },
  markNotificationRead: (id) =>
    set((state) => ({
      notifications: state.notifications.map((notification) =>
        notification.id === id ? { ...notification, read: true } : notification
      ),
    })),
  markAllNotificationsRead: () =>
    set((state) => ({
      notifications: state.notifications.map((notification) => ({ ...notification, read: true })),
    })),
  clearNotifications: () => set({ notifications: [] }),
  isNotificationPanelOpen: false,
  setNotificationPanelOpen: (isOpen) => set({ isNotificationPanelOpen: isOpen }),

  // ─── UI State ─────────────────────────────────────────────────────────────
  sidebarCollapsed: false,
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

  tapFeedback: null, // 'success' | 'warning' | 'error' | null
  setTapFeedback: (feedback) => {
    set({ tapFeedback: feedback });
    setTimeout(() => set({ tapFeedback: null }), 3500);
  },
}));
