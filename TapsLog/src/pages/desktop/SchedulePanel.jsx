/**
 * SchedulePanel.jsx — Column 3 of Desktop Dashboard (Minimalist Vertical Timeline & Week View)
 *
 * Upgrades:
 * - Streamlined vertical timeline with continuous guide rail & chronological dot connectors.
 * - Active class highlighted with soft glowing indicator and quick Start Session action.
 * - Modal [ Week View ]: Timetable matrix showing all class slots across Mon-Sat.
 * - Live PST Clock banner.
 */

import { useEffect, useState, useMemo } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useSchedule } from '../../hooks/useSchedule';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { attendanceService } from '../../api/attendanceService';
import {
  Calendar,
  Clock,
  RefreshCw,
  Loader2,
  Play,
  Square,
  Grid,
  X,
  MapPin,
  CheckCircle2
} from 'lucide-react';

// Helper: convert raw HH:MM:SS or HH:MM to 12-hour format (e.g. "11:00 PM")
function fmt12(timeStr) {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return timeStr;
  let h = parseInt(parts[0], 10);
  const m = parts[1].padStart(2, '0');
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

// Helper: format a start + end time range (e.g. "8:00 AM – 10:00 AM")
function fmtRange(start, end) {
  const s = fmt12(start);
  const e = fmt12(end);
  if (s && e) return `${s} – ${e}`;
  return s || e || 'TBA';
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const FULL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_ORDER = {
  'monday': 1, 'mon': 1,
  'tuesday': 2, 'tue': 2, 'tues': 2,
  'wednesday': 3, 'wed': 3,
  'thursday': 4, 'thu': 4, 'thur': 4, 'thurs': 4,
  'friday': 5, 'fri': 5,
  'saturday': 6, 'sat': 6,
  'sunday': 7, 'sun': 7
};

export function SchedulePanel() {
  const user = useAppStore((s) => s.user);
  const allSchedules = useAppStore((s) => s.allSchedules);
  const currentClassStore = useAppStore((s) => s.currentClass);
  const nextClassStore = useAppStore((s) => s.nextClass);
  const activeSession = useAppStore((s) => s.activeSession);
  const sessionStatus = useAppStore((s) => s.sessionStatus);
  const setActiveSession = useAppStore((s) => s.setActiveSession);
  const setSessionStatus = useAppStore((s) => s.setSessionStatus);
  const addToast = useAppStore((s) => s.addToast);

  const { loading, refresh } = useSchedule(user?.faculty_id || user?.id || user?.name);
  const [starting, setStarting] = useState(false);
  const [pstTime, setPstTime] = useState('');
  const [showWeekModal, setShowWeekModal] = useState(false);
  const [overrideClass, setOverrideClass] = useState(null);

  // Live Philippine Standard Time (PST) Clock
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      setPstTime(now.toLocaleTimeString('en-US', {
        timeZone: 'Asia/Manila',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
      }));
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  // Filter subjects taught by this professor (excluding archived)
  const teacherClasses = useMemo(() => {
    let list = (allSchedules || []).filter((s) => !s.is_archived);
    if (user?.name && (user?.role === 'teacher' || user?.role === 'TEACHER')) {
      list = list.filter(
        (s) =>
          s.instructor?.toLowerCase().includes(user.name.toLowerCase()) ||
          user.name.toLowerCase().includes(s.instructor?.toLowerCase())
      );
    }
    return [...list].sort((a, b) => {
      const dayA = DAY_ORDER[(a.day_of_week || '').toLowerCase().trim()] || 99;
      const dayB = DAY_ORDER[(b.day_of_week || '').toLowerCase().trim()] || 99;
      if (dayA !== dayB) return dayA - dayB;
      return (a.start_time || '').localeCompare(b.start_time || '');
    });
  }, [allSchedules, user]);

  const parseTimeMinutes = (timeStr) => {
    if (!timeStr) return 0;
    const parts = String(timeStr).split(':');
    return parseInt(parts[0], 10) * 60 + parseInt(parts[1] || '0', 10);
  };

  const todayName = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
  const todayWeekday = todayName;
  const nowPST = new Date();
  const timeParts = nowPST.toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour12: false, hour: '2-digit', minute: '2-digit' }).split(':');
  const currentMinutes = parseInt(timeParts[0], 10) * 60 + parseInt(timeParts[1] || '0', 10);

  const getDayOffset = (dayStr) => {
    const todayIndex = DAY_ORDER[todayName.toLowerCase()] || 1;
    const days = (dayStr || '').split(/[,/]+/).map((d) => d.trim().toLowerCase());
    let minDiff = 999;
    for (const d of days) {
      const idx = DAY_ORDER[d];
      if (idx) {
        let diff = (idx - todayIndex + 7) % 7;
        if (diff < minDiff) minDiff = diff;
      }
    }
    return minDiff === 999 ? 7 : minDiff;
  };

  // Rank classes: classes today that haven't ended first, then upcoming days, then past classes from earlier today
  const rankedClasses = useMemo(() => {
    if (!teacherClasses.length) return [];
    return [...teacherClasses].map((cls) => {
      const dayOffset = getDayOffset(cls.day_of_week);
      const startMins = parseTimeMinutes(cls.start_time);
      const endMins = parseTimeMinutes(cls.end_time) || (startMins + 60);

      const isToday = dayOffset === 0;
      const isEndedToday = isToday && endMins <= currentMinutes;

      let futureDistance;
      if (isEndedToday) {
        futureDistance = (7 * 1440) + startMins - currentMinutes;
      } else {
        futureDistance = (dayOffset * 1440) + startMins - currentMinutes;
      }

      return {
        ...cls,
        isToday,
        isEndedToday,
        futureDistance
      };
    }).sort((a, b) => a.futureDistance - b.futureDistance);
  }, [teacherClasses, todayName, currentMinutes]);

  const isSessionActive = sessionStatus === 'ACTIVE' && !!activeSession;

  const activeMatchedClass = isSessionActive
    ? teacherClasses.find(
        (s) => (s.course_id || s.id || s.session_id) === (activeSession.id || activeSession.course_id)
      ) || activeSession
    : null;

  const currentClass = isSessionActive
    ? activeMatchedClass
    : rankedClasses[0] || teacherClasses[0] || null;

  const nextClass = rankedClasses.find((s) => (s.id || s.session_id) !== (currentClass?.id || currentClass?.session_id)) || null;

  const isTrulyActiveNow = isSessionActive;

  const isClassToday = currentClass?.day_of_week
    ? (currentClass.day_of_week || '').toLowerCase().includes(todayName.toLowerCase())
    : false;

  const handleStopSession = async () => {
    const sId = activeSession?.session_db_id || activeSession?.session_id || activeSession?.id;
    setStarting(true);
    try {
      if (sId) {
        await attendanceService.stopSession({
          session_id: sId,
          course_id: activeSession?.course_id || activeSession?.id
        });
      }
    } catch (err) {
      console.warn('Session stop warning:', err);
    } finally {
      setActiveSession(null);
      setSessionStatus('IDLE');
      try {
        localStorage.removeItem('tapslog_active_session');
        localStorage.setItem('tapslog_session_status', 'IDLE');
      } catch (e) {}
      setStarting(false);
      addToast({
        message: 'Session concluded. Ready for next class.',
        type: 'info'
      });
    }
  };

  const handleStartSession = async (cls, forceOverride = false) => {
    if (!cls) return;
    setStarting(true);
    try {
      const targetCourseId = cls.course_id || cls.id || cls.session_id;
      const targetTeacherId = user?.teacher_id || user?.id || user?.user_id;
      const res = await attendanceService.startSession({
        course_id: targetCourseId,
        teacher_id: targetTeacherId,
        grace_period_mins: 15,
        force_override: forceOverride
      });
      setActiveSession({
        id: targetCourseId,
        session_db_id: res.session?.id || res.session_id,
        subject: cls.subject || cls.course_name,
        section: cls.section,
        course_code: cls.course_code,
        room: cls.room || cls.room_assignment
      });
      setSessionStatus('ACTIVE');
      addToast({ message: `Session activated for ${cls.subject || cls.course_name}`, type: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to start session';
      addToast({ message: msg, type: 'error' });
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-white px-4 py-4 space-y-4 overflow-y-auto">
      {/* Header with Live PST Clock & Controls */}
      <div className="flex items-center justify-between pb-2 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-blue-700" />
          <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Schedule</h2>
        </div>

        <div className="flex items-center gap-1.5">
          {pstTime && (
            <div className="flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 border border-blue-100 text-[10px] font-mono font-bold text-blue-700">
              <Clock className="w-3 h-3 text-blue-600" />
              <span>{pstTime}</span>
            </div>
          )}

          <button
            onClick={() => setShowWeekModal(true)}
            title="View Full Week Timetable"
            className="btn-ghost text-xs p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-blue-700 hover:bg-blue-50 flex items-center gap-1"
          >
            <Grid className="w-3.5 h-3.5 text-blue-600" />
            <span className="text-[10px] font-bold hidden sm:inline">Week View</span>
          </button>

          <button
            onClick={refresh}
            disabled={loading}
            className="text-slate-400 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 transition-colors"
            title="Refresh Schedule"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Quick Launch Active / Next Class Card */}
      {currentClass && (
        <div className={`p-3.5 rounded-2xl border-2 flex items-center justify-between gap-3 shadow-xs ${
          isTrulyActiveNow ? 'border-emerald-300 bg-emerald-50/60' : 'border-blue-200 bg-blue-50/60'
        }`}>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              {isTrulyActiveNow ? (
                <span className="text-[9px] font-extrabold text-emerald-700 uppercase bg-emerald-100 px-1.5 py-0.5 rounded-md border border-emerald-300 animate-pulse">
                  ACTIVE NOW
                </span>
              ) : (
                <span className="text-[9px] font-extrabold text-blue-700 uppercase bg-blue-100 px-1.5 py-0.5 rounded-md border border-blue-200">
                  UPCOMING · {currentClass.day_of_week || 'Next'}
                </span>
              )}
              <span className="text-[10px] font-mono text-slate-500">
                {fmtRange(currentClass.start_time, currentClass.end_time)}
              </span>
            </div>
            <p className="text-xs font-bold text-slate-900 leading-tight mt-1 truncate">
              {currentClass.subject || currentClass.course_name}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {currentClass.section} · {currentClass.room || 'Room TBA'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isTrulyActiveNow ? (
              <button
                onClick={handleStopSession}
                disabled={starting}
                title="Conclude active attendance session"
                className="px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all shadow-xs cursor-pointer bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-60"
              >
                {starting ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Square className="w-3 h-3 fill-current" />
                )}
                Conclude
              </button>
            ) : (
              <button
                onClick={() => {
                  if (isClassToday) {
                    handleStartSession(currentClass);
                  } else {
                    setOverrideClass(currentClass);
                  }
                }}
                disabled={starting}
                title={!isClassToday ? `Scheduled on ${currentClass.day_of_week}. Click to start makeup/test session.` : 'Start attendance scan'}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all shadow-xs cursor-pointer ${
                  isClassToday
                    ? 'bg-blue-700 hover:bg-blue-800 text-white'
                    : 'bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300'
                } disabled:opacity-60`}
              >
                {starting ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                {isClassToday ? 'Start' : `${currentClass.day_of_week} · Test`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Minimalist Vertical Timeline with Dot Connectors */}
      <div className="space-y-3 pt-1">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
            Chronological Timeline ({teacherClasses.length})
          </p>
        </div>

        {teacherClasses.length === 0 ? (
          <div className="p-4 rounded-xl border border-dashed border-slate-200 text-center text-xs text-slate-400">
            No classes scheduled.
          </div>
        ) : (
          <div className="relative pl-4 space-y-4 before:absolute before:left-1.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-slate-200">
            {teacherClasses.map((cls, i) => {
              const isCurrent = (currentClass?.session_id === cls.session_id) || (isTrulyActiveNow && (activeSession?.id === (cls.course_id || cls.id)));
              const scheduledDays = (cls.day_of_week || '').split(/[,/]+/).map((d) => d.trim().toLowerCase());
              const isToday = scheduledDays.includes(todayName.toLowerCase());
              const endMins = parseTimeMinutes(cls.end_time) || (parseTimeMinutes(cls.start_time) + 60);
              const isEnded = isToday && endMins <= currentMinutes && !isCurrent;
              const statusDisplay = isCurrent && isTrulyActiveNow ? 'ACTIVE' : (isEnded ? 'COMPLETED' : (cls.status || 'PENDING'));
              return (
                <div key={`${cls.id || cls.session_id}-${cls.day_of_week || i}-${i}`} className="relative group">
                  {/* Timeline Node Dot */}
                  <div
                    className={`absolute -left-4 top-2.5 w-3 h-3 rounded-full border-2 transition-all ${
                      isCurrent
                        ? 'bg-blue-600 border-white ring-2 ring-blue-500 animate-pulse'
                        : 'bg-white border-slate-300 group-hover:border-blue-500'
                    }`}
                  />

                  {/* Class Card */}
                  <div
                    onClick={() => setActiveSession(cls)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer ${
                      isCurrent
                        ? 'border-blue-300 bg-blue-50/40 shadow-xs'
                        : 'border-slate-100 hover:border-slate-300 bg-slate-50/50 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">
                          {cls.subject || cls.course_name}
                        </p>
                        <p className="text-[11px] text-slate-500 font-medium">
                          {cls.section || 'General'}
                        </p>
                      </div>
                      <StatusBadge status={statusDisplay} />
                    </div>

                    <div className="flex items-center gap-3 mt-2 text-[10px] text-slate-400 font-mono">
                      <span className="flex items-center gap-1 text-slate-600 font-semibold">
                        <Calendar className="w-3 h-3 text-slate-400" />
                        {cls.day_of_week || 'TBA'}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" />
                        {fmtRange(cls.start_time, cls.end_time)}
                      </span>
                      {cls.room && (
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          {cls.room}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Week View Timetable Modal */}
      {showWeekModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden flex flex-col max-h-[85vh]">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <Grid className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Weekly Master Timetable</h3>
                  <p className="text-xs text-slate-500">Overview of all assigned classes across Mon – Sat</p>
                </div>
              </div>
              <button
                onClick={() => setShowWeekModal(false)}
                className="w-8 h-8 rounded-full hover:bg-slate-200 flex items-center justify-center text-slate-500 hover:text-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Matrix Grid */}
            <div className="p-5 overflow-x-auto flex-1">
              <div className="grid grid-cols-6 gap-3 min-w-[700px]">
                {FULL_DAYS.map((day) => {
                  const dayClasses = teacherClasses.filter((c) => c.day_of_week === day);
                  return (
                    <div key={day} className="flex flex-col space-y-2">
                      <div className="p-2 rounded-xl bg-slate-100 text-center font-bold text-xs text-slate-700">
                        {day.slice(0, 3)}
                      </div>

                      <div className="space-y-2 min-h-[120px]">
                        {dayClasses.length === 0 ? (
                          <div className="h-20 border border-dashed border-slate-200 rounded-xl flex items-center justify-center text-[10px] text-slate-400">
                            Free
                          </div>
                        ) : (
                          dayClasses.map((cls, idx) => (
                            <div
                              key={idx}
                              className="p-2.5 rounded-xl border border-blue-200 bg-blue-50/70 space-y-1 shadow-2xs hover:border-blue-400 transition-colors"
                            >
                              <p className="text-[11px] font-bold text-slate-800 leading-tight line-clamp-2">
                                {cls.subject || cls.course_name}
                              </p>
                              <p className="text-[10px] text-blue-700 font-semibold">{cls.section}</p>
                              <p className="text-[9px] font-mono text-slate-500">
                                {fmtRange(cls.start_time, cls.end_time)}
                              </p>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-slate-100 flex justify-end bg-slate-50">
              <button
                onClick={() => setShowWeekModal(false)}
                className="btn-primary text-xs px-4 py-2 bg-blue-700 hover:bg-blue-800"
              >
                Close Timetable
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Override / Makeup Class Confirmation Modal */}
      {overrideClass && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
              <Play className="w-6 h-6 fill-current" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-bold text-slate-900">Start Makeup / Test Class?</h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                <span className="font-semibold text-slate-800">{overrideClass.subject || overrideClass.course_name}</span> is regularly scheduled for <span className="font-semibold text-amber-700">{overrideClass.day_of_week}</span>.
              </p>
              <p className="text-[11px] text-slate-400">
                Would you like to start a live session today ({todayWeekday}) for makeup lecture or attendance testing?
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setOverrideClass(null)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const target = overrideClass;
                  setOverrideClass(null);
                  // force_override = true: bypasses day-of-week guard for makeup/test sessions
                  handleStartSession(target, true);
                }}
                disabled={starting}
                className="flex-1 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
              >
                {starting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Start Session'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SchedulePanel;
