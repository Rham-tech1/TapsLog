/**
 * useAttendance — handles manual and NFC scan submissions for active sessions
 * Emits rich feedback payloads for the Glassmorphism Tap HUD overlay
 */
import { useState } from 'react';
import { scanCard } from '../api/attendanceService';
import { useAppStore } from '../store/useAppStore';
import { playBeep } from '../lib/utils';

export function useAttendance() {
  const [loading, setLoading]   = useState(false);
  const addScanEvent             = useAppStore((s) => s.addScanEvent);
  const addAttendanceNotification = useAppStore((s) => s.addAttendanceNotification);
  const addToast                 = useAppStore((s) => s.addToast);
  const setTapFeedback           = useAppStore((s) => s.setTapFeedback);

  const submitScan = async ({ session_id, card_uid }) => {
    setLoading(true);
    try {
      const result = await scanCard({ session_id, card_uid });

      // Normalize student fields — backend may return student as a nested object or flat string
      const studentName = typeof result.student === 'object'
        ? (result.student?.full_name || result.student?.name || 'Student')
        : (result.student || 'Student');
      const studentId = result.student_id
        || (typeof result.student === 'object' ? result.student?.student_id : null)
        || result.log?.student_id;
      const program = result.program
        || (typeof result.student === 'object' ? result.student?.program : null)
        || 'BSIT';

      const scanEvent = {
        ...result,
        student: studentName,
        student_id: studentId,
        program,
        scanned_at: result.log?.scanned_at || result.scanned_at || new Date().toISOString(),
      };
      addScanEvent(scanEvent);
      addAttendanceNotification(scanEvent);

      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      if (result.status === 'PRESENT') {
        addToast({ message: `✅ ${studentName} — Time In (PRESENT)`, type: 'success' });
        setTapFeedback({
          type: 'success',
          status: 'PRESENT',
          student: studentName,
          student_id: studentId,
          section: result.section || 'General',
          program,
          time: timestamp,
          action: result.action || 'TIME_IN'
        });
        playBeep('success');
      } else if (result.status === 'LATE') {
        addToast({ message: `⏰ ${studentName} — Time In (LATE)`, type: 'warning' });
        setTapFeedback({
          type: 'warning',
          status: 'LATE',
          student: studentName,
          student_id: studentId,
          section: result.section || 'General',
          program,
          time: timestamp,
          action: result.action || 'TIME_IN',
          late_minutes: result.late_minutes
        });
        playBeep('warning');
      } else if (result.status === 'COMPLETED' || result.action === 'TIME_OUT') {
        addToast({ message: `🔵 ${studentName} — Time Out`, type: 'info' });
        setTapFeedback({
          type: 'info',
          status: 'COMPLETED',
          student: studentName,
          student_id: studentId,
          section: result.section || 'General',
          program,
          time: timestamp,
          action: 'TIME_OUT'
        });
        playBeep('success');
      }

      return result;
    } catch (err) {
      const resData = err.response?.data;
      const msg = resData?.message || resData?.error || err.friendlyMessage || err.message || 'Attendance scan failed.';
      const action = resData?.action;

      if (action === 'COOLDOWN_ACTIVE') {
        const studentName = typeof resData?.student === 'object'
          ? (resData.student?.full_name || resData.student?.name || 'Student')
          : (resData?.student || 'Student');
        const studentId = typeof resData?.student === 'object'
          ? resData.student?.student_id
          : resData?.student_id;
        const program = typeof resData?.student === 'object'
          ? resData.student?.program
          : 'BSIT';

        const reminderMsg = "Already Tapped In — Double-tapping is disabled. Please wait before tapping out.";
        addToast({ message: `⚠️ ${reminderMsg}`, type: 'warning' });
        setTapFeedback({
          type: 'warning',
          status: 'COOLDOWN',
          student: studentName,
          student_id: studentId,
          program: program,
          message: reminderMsg,
          action: 'COOLDOWN_ACTIVE'
        });
        playBeep('warning');
      } else if (action === 'ALREADY_COMPLETED') {
        const studentName = typeof resData?.student === 'object'
          ? (resData.student?.full_name || resData.student?.name || 'Student')
          : (resData?.student || 'Student');
        const studentId = typeof resData?.student === 'object'
          ? resData.student?.student_id
          : resData?.student_id;
        const program = typeof resData?.student === 'object'
          ? resData.student?.program
          : 'BSIT';

        const completedMsg = "Attendance already completed (Time In and Time Out recorded).";
        addToast({ message: `ℹ️ ${completedMsg}`, type: 'info' });
        setTapFeedback({
          type: 'info',
          status: 'COMPLETED',
          student: studentName,
          student_id: studentId,
          program: program,
          message: completedMsg,
          action: 'TIME_OUT'
        });
        playBeep('success');
      } else {
        addToast({ message: `❌ ${msg}`, type: 'error' });
        setTapFeedback({
          type: 'error',
          status: 'REJECTED',
          message: msg,
          action: 'REJECTED'
        });
        playBeep('error');
      }
      throw err;
    } finally {
      setLoading(false);
    }
  };

  return { submitScan, loading };
}
