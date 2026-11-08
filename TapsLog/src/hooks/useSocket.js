/**
 * useSocket — subscribes to backend WebSocket events for live attendance updates
 */
import { useEffect } from 'react';
import { getSocket, joinSessionRoom, leaveSessionRoom } from '../api/socketService';
import { useAppStore } from '../store/useAppStore';
import { playBeep } from '../lib/utils';

export function useSocket(sessionId) {
  const addScanEvent             = useAppStore((s) => s.addScanEvent);
  const addAttendanceNotification = useAppStore((s) => s.addAttendanceNotification);
  const addToast                 = useAppStore((s) => s.addToast);
  const setTapFeedback           = useAppStore((s) => s.setTapFeedback);

  useEffect(() => {
    const socket = getSocket();

    socket.on('connect', () => {
      console.log('[Socket] Connected to server.');
      if (sessionId) joinSessionRoom(sessionId);
    });

    socket.on('disconnect', (reason) => {
      console.warn('[Socket] Disconnected:', reason);
    });

    socket.on('attendance_event', (event) => {
      addScanEvent(event);
      addAttendanceNotification(event);

      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      if (event.status === 'PRESENT' || event.action === 'STUDENT_TIME_IN') {
        setTapFeedback({
          type: 'success',
          status: 'PRESENT',
          student: event.student || event.full_name || 'Student',
          student_id: event.student_id,
          section: event.section,
          program: event.program,
          time: timestamp,
          action: 'TIME_IN'
        });
        playBeep('success');
      } else if (event.status === 'LATE') {
        setTapFeedback({
          type: 'warning',
          status: 'LATE',
          student: event.student || event.full_name || 'Student',
          student_id: event.student_id,
          section: event.section,
          program: event.program,
          time: timestamp,
          action: 'TIME_IN',
          late_minutes: event.late_minutes
        });
        playBeep('warning');
      } else if (event.status === 'COMPLETED' || event.action === 'TIME_OUT') {
        setTapFeedback({
          type: 'info',
          status: 'COMPLETED',
          student: event.student || event.full_name || 'Student',
          student_id: event.student_id,
          section: event.section,
          program: event.program,
          time: timestamp,
          action: 'TIME_OUT'
        });
        playBeep('success');
      }
    });

    socket.on('error_event', (err) => {
      setTapFeedback({
        type: 'error',
        status: 'REJECTED',
        message: err.message || 'Verification Error',
        action: 'ERROR'
      });
      playBeep('error');
      addToast({ message: err.message, type: 'error' });
    });

    socket.on('connect_error', (err) => {
      console.error('[Socket] Connection error:', err.message);
    });

    return () => {
      if (sessionId) leaveSessionRoom(sessionId);
      socket.off('attendance_event');
      socket.off('error_event');
      socket.off('connect');
      socket.off('disconnect');
      socket.off('connect_error');
    };
  }, [sessionId, addScanEvent, addAttendanceNotification, setTapFeedback, addToast]);
}
