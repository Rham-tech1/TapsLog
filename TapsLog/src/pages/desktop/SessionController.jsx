/**
 * SessionController.jsx — High-Precision Attendance Session Engine & Scanner Hub
 *
 * Upgrades:
 * - Real-Time System Clock with Live Auto-Detection of currently scheduled classes.
 * - Manual Course Override Dropdown: Teachers can start attendance for ANY assigned course
 *   on-the-fly (handles early arrival, room swaps, or makeup classes).
 * - Interactive Grace Period Slider (10m–30m, default 15m) configuring dynamic LATE threshold.
 * - 2-Tap Scenario Engine Integration (1st tap: Time In, 2nd tap: Time Out / Dismissal, 15m Cooldown).
 * - Web NFC hardware scanner listener + USB / Manual UID fallback input.
 * - Session Stop triggers automated absent backfilling for unreached enrolled students.
 */

import { useState, useEffect, useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useAttendance } from '../../hooks/useAttendance';
import { useWebNFC } from '../../hooks/useWebNFC';
import { attendanceService } from '../../api/attendanceService';
import courseService from '../../api/courseService';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { formatTime } from '../../lib/utils';
import {
  Play,
  Square,
  ScanLine,
  Loader2,
  Zap,
  Clock,
  Wifi,
  Sliders,
  BookOpen,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Users
} from 'lucide-react';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function parseTime(value) {
  const match = value?.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;

  let hour = Number(match[1]) % 12;
  if (match[3].toUpperCase() === 'PM') hour += 12;
  return { hour, minute: Number(match[2]) };
}

function getScheduledClass(classes, now) {
  const weekday = WEEKDAYS[now.getDay()];
  return classes.find((cls) => {
    if (cls.day_of_week && cls.day_of_week !== weekday) return false;
    const start = parseTime(cls.start_time);
    const end = parseTime(cls.end_time);
    if (!start || !end) return false;

    const startMinutes = start.hour * 60 + start.minute;
    const endMinutes = end.hour * 60 + end.minute;
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return currentMinutes >= startMinutes && currentMinutes < endMinutes;
  }) || null;
}

export function SessionController() {
  const [manualUID, setManualUID] = useState('');
  const [actionLoading, setActionLoading] = useState(null);
  const [gracePeriodMins, setGracePeriodMins] = useState(15);
  const [teacherCourses, setTeacherCourses] = useState([]);
  const [selectedCourseId, setSelectedCourseId] = useState('');
  const [currentTime, setCurrentTime] = useState(() => new Date());

  const user = useAppStore((s) => s.user);
  const allSchedules = useAppStore((s) => s.allSchedules);
  const activeSession = useAppStore((s) => s.activeSession);
  const setActiveSession = useAppStore((s) => s.setActiveSession);
  const sessionStatus = useAppStore((s) => s.sessionStatus);
  const setSessionStatus = useAppStore((s) => s.setSessionStatus);
  const addToast = useAppStore((s) => s.addToast);
  const addNotification = useAppStore((s) => s.addNotification);
  const lastScan = useAppStore((s) => s.lastScan);

  const { submitScan, loading: scanLoading } = useAttendance();
  const {
    isSupported: isNfcSupported,
    isScanning: isNfcScanning,
    startScanning: startNfcScanning,
    stopScanning: stopNfcScanning
  } = useWebNFC();

  // 1. Clock ticker every second
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  
  // Auto-sync active session from backend on mount or reload
  useEffect(() => {
    async function syncActiveSession() {
      const teacherId = user?.teacher_id || user?.id;
      if (!teacherId) return;
      try {
        const res = await attendanceService.getActiveSessionForTeacher(teacherId);
        if (res && res.success && res.active && res.session) {
          setActiveSession(res.session);
          setSessionStatus('ACTIVE');
          if (res.session.course_id) {
            setSelectedCourseId(res.session.course_id);
          }
        } else if (res && res.success && !res.active) {
          setActiveSession(null);
          setSessionStatus('IDLE');
        }
      } catch (err) {
        console.warn('[SessionController] Active session check:', err.message);
      }
    }
    syncActiveSession();
  }, [user, setActiveSession, setSessionStatus]);

  // 2. Fetch teacher assigned courses from API
  useEffect(() => {
    async function loadCourses() {
      const teacherId = user?.teacher_id || user?.id;
      if (!teacherId) return;
      try {
        const res = await courseService.getTeacherCourses(teacherId);
        const list = res.courses || (Array.isArray(res) ? res : []);
        setTeacherCourses(list.filter((c) => !c.is_archived));
      } catch (err) {
        console.warn('[SessionController] Could not fetch teacher courses:', err.message);
      }
    }
    loadCourses();
  }, [user]);

  // Combine courses from API and schedules (excluding archived)
  const availableCourses = useMemo(() => {
    const map = new Map();
    teacherCourses.filter((c) => !c.is_archived).forEach((c) => {
      map.set(c.id, {
        id: c.id,
        course_id: c.id,
        subject: c.course_name || c.subject || c.course_code,
        course_code: c.course_code,
        section: c.section,
        room: c.room || 'Room TBA',
      });
    });
    (allSchedules || []).filter((s) => !s.is_archived).forEach((s) => {
      const id = s.course_id || s.id || s.session_id;
      if (!map.has(id)) {
        map.set(id, {
          id,
          course_id: id,
          subject: s.subject || s.course_name || s.course_code,
          course_code: s.course_code || s.subject,
          section: s.section,
          room: s.room || 'Room TBA',
          day_of_week: s.day_of_week,
          start_time: s.start_time,
          end_time: s.end_time,
        });
      }
    });
    return Array.from(map.values());
  }, [teacherCourses, allSchedules]);

  const todayWeekday = WEEKDAYS[currentTime.getDay()];
  const todayCourses = useMemo(() => {
    return availableCourses.filter((c) => c.day_of_week && c.day_of_week.includes(todayWeekday));
  }, [availableCourses, todayWeekday]);

  const otherCourses = useMemo(() => {
    return availableCourses.filter((c) => !c.day_of_week || !c.day_of_week.includes(todayWeekday));
  }, [availableCourses, todayWeekday]);

  // Scheduled course at current time
  const autoScheduledClass = useMemo(
    () => getScheduledClass(availableCourses, currentTime),
    [availableCourses, currentTime]
  );

  // Determine targeted course: explicit selection or auto-detected scheduled class
  const targetedCourse = useMemo(() => {
    if (sessionStatus === 'ACTIVE') return activeSession;
    if (selectedCourseId) {
      return availableCourses.find((c) => c.id === selectedCourseId) || null;
    }
    return autoScheduledClass || (todayCourses.length > 0 ? todayCourses[0] : (availableCourses.length > 0 ? availableCourses[0] : null));
  }, [sessionStatus, activeSession, selectedCourseId, autoScheduledClass, todayCourses, availableCourses]);

  // Auto-set selectedCourseId if autoScheduledClass detected and no manual choice
  useEffect(() => {
    if (sessionStatus !== 'ACTIVE' && autoScheduledClass && !selectedCourseId) {
      setSelectedCourseId(autoScheduledClass.id);
    }
  }, [autoScheduledClass, selectedCourseId, sessionStatus]);

  // Web NFC auto-listen when session is ACTIVE
  useEffect(() => {
    const sId = activeSession?.session_db_id || activeSession?.session_id || activeSession?.id;
    if (sessionStatus === 'ACTIVE' && isNfcSupported && !isNfcScanning && sId) {
      startNfcScanning({
        onReading: ({ serialNumber, rawUid }) => {
          submitScan({
            session_id: sId,
            card_uid: serialNumber || rawUid,
          });
        }
      });
    } else if (sessionStatus !== 'ACTIVE' && isNfcScanning) {
      stopNfcScanning();
    }
  }, [sessionStatus, isNfcSupported, isNfcScanning, activeSession, submitScan, startNfcScanning, stopNfcScanning]);

  // ==========================================================================
  // START ATTENDANCE SCANNING SESSION
  // ==========================================================================
  const handleStartSession = async () => {
    if (!targetedCourse) {
      addToast({ message: 'Please select a course to start attendance.', type: 'warning' });
      return;
    }
    const courseId = targetedCourse.id || targetedCourse.course_id;
    const teacherId = user?.teacher_id || user?.id;
    setActionLoading('activate');

    try {
      const res = await attendanceService.startSession({
        course_id: courseId,
        teacher_id: teacherId,
        grace_period_mins: gracePeriodMins,
      });

      const sessionDbId = res.session?.id || res.session_id || courseId;
      setActiveSession({
        ...targetedCourse,
        session_id: sessionDbId,
        session_db_id: sessionDbId,
        grace_period_mins: gracePeriodMins,
        status: 'ACTIVE',
        started_at: new Date().toISOString(),
      });
      setSessionStatus('ACTIVE');

      addToast({
        message: `Attendance session live! Grace threshold: ${gracePeriodMins} mins`,
        type: 'success'
      });
      addNotification({
        message: `${targetedCourse.subject || 'Course'} attendance session started`,
        type: 'success'
      });
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to start session';
      addToast({ message: msg, type: 'error' });
    } finally {
      setActionLoading(null);
    }
  };

  // ==========================================================================
  // END ATTENDANCE SESSION (Triggers Absent Backfill on Backend)
  // ==========================================================================
  const handleStopSession = async () => {
    const sId = activeSession?.session_db_id || activeSession?.session_id || activeSession?.id;
    setActionLoading('close');

    try {
      if (sId) {
        await attendanceService.stopSession({
          session_id: sId,
          course_id: activeSession?.course_id || activeSession?.id
        });
      }
    } catch (err) {
      console.warn('[SessionController] Stop session warning:', err);
    } finally {
      setActiveSession(null);
      setSessionStatus('IDLE');
      try {
        localStorage.removeItem('tapslog_active_session');
        localStorage.setItem('tapslog_session_status', 'IDLE');
      } catch (e) {}
      setActionLoading(null);
      addToast({
        message: 'Session concluded. Ready for next class.',
        type: 'info'
      });
      addNotification({
        message: `${activeSession?.subject || 'Class'} session concluded`,
        type: 'info'
      });
    }
  };

  // ==========================================================================
  // MANUAL SCAN SUBMIT
  // ==========================================================================
  const handleManualScan = async (e) => {
    e.preventDefault();
    const sId = activeSession?.session_db_id || activeSession?.session_id;
    if (!manualUID.trim() || !sId) return;

    try {
      await submitScan({ session_id: sId, card_uid: manualUID.trim() });
      setManualUID('');
    } catch (err) {
      // Handled in useAttendance
    }
  };

  return (
    <div className="flex flex-col min-h-full overflow-y-auto pb-24 bg-white px-3.5 sm:px-4 py-4 space-y-4">
      {/* Header & Clock */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold">
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Session Controller</h2>
            <p className="text-[10px] text-slate-400 font-medium">Real-Time Attendance Engine</p>
          </div>
        </div>

        <div className="text-right">
          <span className="text-xs font-mono font-bold text-slate-700 block">
            {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
          <span className="text-[10px] text-slate-400 font-medium">
            {WEEKDAYS[currentTime.getDay()]}
          </span>
        </div>
      </div>

      {/* ─── 1. TOP: ACTIVE SESSION BANNER (Prominently Pinned) ─── */}
      {sessionStatus === 'ACTIVE' ? (
        <div className="p-4 rounded-2xl border-2 border-emerald-400/70 bg-gradient-to-br from-emerald-50 via-teal-50 to-slate-50 space-y-3 relative overflow-hidden shadow-xs">
          <div className="flex items-start justify-between">
            <div className="min-w-0 pr-2">
              <div className="flex items-center gap-2 mb-1">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600"></span>
                </span>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 bg-emerald-200/80 px-2.5 py-0.5 rounded-full inline-block">
                  Live Active Session
                </span>
              </div>
              <h3 className="text-base font-bold text-slate-900 truncate tracking-tight">
                {targetedCourse?.subject || targetedCourse?.course_name || targetedCourse?.course_code}
              </h3>
              <p className="text-xs text-slate-600 font-medium mt-0.5">
                {targetedCourse?.course_code ? `[${targetedCourse.course_code}] ` : ''}
                {targetedCourse?.section || 'Default Section'} · {targetedCourse?.room || 'Room TBA'}
              </p>
            </div>
            <StatusBadge status="ACTIVE" />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-emerald-200/70 text-[11px] text-slate-700 font-medium">
            <span className="flex items-center gap-1.5 font-mono">
              <Clock className="w-3.5 h-3.5 text-emerald-600" />
              Grace: {activeSession?.grace_period_mins || gracePeriodMins} mins
            </span>
            <span className="font-semibold text-emerald-800 flex items-center gap-1">
              ⚡ Anti-Spam Protected
            </span>
          </div>

          <button
            onClick={handleStopSession}
            disabled={actionLoading === 'close'}
            className="w-full mt-2 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 bg-rose-600 hover:bg-rose-700 text-white shadow-sm transition-colors"
          >
            {actionLoading === 'close' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Square className="w-3.5 h-3.5 fill-white" />
                <span>CONCLUDE / END ATTENDANCE SESSION</span>
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="p-3 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center">
          <p className="text-xs text-slate-500 font-medium">
            No active session running · Select a course below to begin
          </p>
        </div>
      )}

      {/* Recent Tap HUD Summary */}
      {lastScan && (
        <div className="p-3 bg-white border border-slate-200 rounded-2xl shadow-xs space-y-1.5">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Most Recent Tap</p>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs">
                {lastScan.student?.[0]?.toUpperCase() || 'S'}
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800 leading-tight truncate max-w-[150px]">
                  {lastScan.student}
                </p>
                <p className="text-[10px] text-slate-400 font-mono">
                  {formatTime(lastScan.scanned_at)}
                </p>
              </div>
            </div>
            <StatusBadge status={lastScan.status || lastScan.action} />
          </div>
        </div>
      )}

      {/* Hardware Scanner & Manual UID Entry */}
      <div className="pt-2 border-t border-slate-100 space-y-2">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            Card Reader / Manual UID
          </p>
          {isNfcSupported && (
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${
              isNfcScanning
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-600'
            }`}>
              <Wifi className="w-3 h-3" />
              {isNfcScanning ? 'Web NFC Ready' : 'NFC Inactive'}
            </span>
          )}
        </div>

        <form onSubmit={handleManualScan} className="flex gap-1.5">
          <input
            type="text"
            value={manualUID}
            onChange={(e) => setManualUID(e.target.value.toUpperCase())}
            placeholder={sessionStatus === 'ACTIVE' ? 'Scan or enter UID...' : 'Activate session first'}
            className="input-field font-mono text-xs py-2 uppercase font-semibold"
            disabled={sessionStatus !== 'ACTIVE' || scanLoading}
          />
          <button
            type="submit"
            disabled={!manualUID.trim() || sessionStatus !== 'ACTIVE' || scanLoading}
            className="btn-primary text-xs px-3.5 py-2 shrink-0 flex items-center justify-center bg-blue-700 hover:bg-blue-800"
          >
            {scanLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ScanLine className="w-4 h-4" />}
          </button>
        </form>
      </div>

      {/* ─── 3. BOTTOM: COURSE SELECTION & START CONTROLS ─── */}
      <div className={`space-y-3 p-3.5 rounded-2xl border transition-all ${
        sessionStatus === 'ACTIVE' 
          ? 'bg-slate-50/60 border-slate-200 opacity-75' 
          : 'bg-slate-50 border-slate-200'
      }`}>
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
              Select Course to Scan
            </label>
            {autoScheduledClass && (
              <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                Auto-Detected
              </span>
            )}
          </div>

          <select
            value={selectedCourseId}
            onChange={(e) => setSelectedCourseId(e.target.value)}
            disabled={sessionStatus === 'ACTIVE'}
            className="input-field text-xs bg-white font-medium disabled:bg-slate-100 disabled:text-slate-500"
          >
            {availableCourses.length === 0 ? (
              <option value="">No courses assigned</option>
            ) : (
              <>
                {todayCourses.length > 0 && (
                  <optgroup label={`Scheduled Today (${todayWeekday})`}>
                    {todayCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course_code ? `[${c.course_code}] ` : ''}{c.subject} ({c.section || 'General'})
                      </option>
                    ))}
                  </optgroup>
                )}
                {otherCourses.length > 0 && (
                  <optgroup label="Other Assigned Courses">
                    {otherCourses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.course_code ? `[${c.course_code}] ` : ''}{c.subject} ({c.section || 'General'})
                      </option>
                    ))}
                  </optgroup>
                )}
              </>
            )}
          </select>
        </div>

        {/* Grace Period Slider */}
        <div className="pt-2 border-t border-slate-200/70 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700 flex items-center gap-1">
              <Sliders className="w-3.5 h-3.5 text-blue-600" />
              Grace Period:
            </span>
            <span className="font-extrabold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200 font-mono text-[11px]">
              {gracePeriodMins} Minutes
            </span>
          </div>

          <input
            type="range"
            min="10"
            max="30"
            step="5"
            disabled={sessionStatus === 'ACTIVE'}
            value={gracePeriodMins}
            onChange={(e) => setGracePeriodMins(Number(e.target.value))}
            className="w-full accent-blue-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg disabled:opacity-50"
          />

          <div className="flex justify-between text-[10px] font-semibold text-slate-400">
            <span>10m</span>
            <span>15m (Std)</span>
            <span>20m</span>
            <span>25m</span>
            <span>30m</span>
          </div>
        </div>

        {/* Launch Button or Locked Status */}
        {sessionStatus !== 'ACTIVE' ? (
          <button
            onClick={handleStartSession}
            disabled={!targetedCourse || actionLoading === 'activate'}
            className="btn-primary w-full text-xs font-bold py-3 flex items-center justify-center gap-2 bg-blue-700 hover:bg-blue-800 shadow-md"
          >
            {actionLoading === 'activate' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Play className="w-4 h-4 fill-white" />
                <span>START SCANNING SESSION</span>
              </>
            )}
          </button>
        ) : (
          <div className="text-center py-2.5 text-[11px] font-semibold text-slate-500 bg-slate-100 rounded-xl border border-slate-200">
            🔒 Session currently running · Conclude session above to switch courses
          </div>
        )}
      </div>
    </div>
  );
}

export default SessionController;
