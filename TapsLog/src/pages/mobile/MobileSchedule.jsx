/**
 * MobileSchedule.jsx — Teacher Mobile Schedule (Horizontal Day Selector & 68px Compact Cards)
 *
 * Upgrades:
 * - Horizontal swipeable day selector pills ([ Today ], [ Mon ], [ Tue ], etc.)
 * - Compact ~68px class cards with status badges and quick start action
 * - Recess/pause toggle intentionally excluded
 */

import { useState } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { useSchedule } from '../../hooks/useSchedule';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { attendanceService } from '../../api/attendanceService';
import { Clock, MapPin, RefreshCw, Loader2, Play, Square } from 'lucide-react';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Helper: convert HH:MM:SS → 12-hour format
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

function fmtRange(start, end) {
  const s = fmt12(start);
  const e = fmt12(end);
  if (s && e) return `${s} – ${e}`;
  return s || e || 'TBA';
}

export function MobileSchedule() {
  const user = useAppStore((s) => s.user);
  const allSchedules = useAppStore((s) => s.allSchedules);
  const currentClass = useAppStore((s) => s.currentClass);
  const activeSession = useAppStore((s) => s.activeSession);
  const sessionStatus = useAppStore((s) => s.sessionStatus);
  const setActiveSession = useAppStore((s) => s.setActiveSession);
  const setSessionStatus = useAppStore((s) => s.setSessionStatus);
  const addToast = useAppStore((s) => s.addToast);

  const { loading, refresh } = useSchedule(user?.faculty_id || user?.id || user?.name);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long' });
  const [selectedDay, setSelectedDay] = useState(DAYS.includes(today) ? today : 'Monday');
  const [startingId, setStartingId] = useState(null);

  const teacherClasses = user?.name && (user?.role === 'teacher' || user?.role === 'TEACHER')
    ? (allSchedules || []).filter(
        (s) =>
          s.instructor?.toLowerCase().includes(user.name.toLowerCase()) ||
          user.name.toLowerCase().includes(s.instructor?.toLowerCase())
      )
    : allSchedules || [];

  const dayClasses = teacherClasses.filter((s) => s.day_of_week === selectedDay);

  const handleStartSession = async (cls) => {
    setStartingId(cls.session_id || cls.id);
    // Check if this class is scheduled for today (Manila timezone)
    const todayName = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
    const scheduledDays = (cls.day_of_week || '').split(/[,/]+/).map(d => d.trim().toLowerCase());
    const isScheduledToday = scheduledDays.includes(todayName.toLowerCase());
    try {
      const res = await attendanceService.startSession({
        course_id: cls.course_id || cls.id || cls.session_id,
        teacher_id: user?.teacher_id || user?.id,
        grace_period_mins: 15,
        // Force override allows makeup/test sessions on non-scheduled days
        force_override: !isScheduledToday
      });
      setActiveSession({
        id: cls.course_id || cls.id || cls.session_id,
        session_db_id: res.session?.id,
        subject: cls.subject || cls.course_name,
        section: cls.section,
        course_code: cls.course_code,
        room: cls.room || cls.room_assignment
      });
      setSessionStatus('ACTIVE');
      addToast({ message: `Session active for ${cls.subject || cls.course_name}`, type: 'success' });
    } catch (err) {
      const msg = err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to start session';
      addToast({ message: msg, type: 'error' });
    } finally {
      setStartingId(null);
    }
  };


  const handleStopSession = async (cls) => {
    const sId = activeSession?.session_db_id || activeSession?.session_id || activeSession?.id;
    setStartingId(cls?.session_id || cls?.id || 'stop');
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
      setStartingId(null);
      addToast({
        message: 'Session concluded.',
        type: 'info'
      });
    }
  };

  return (
    <div className="p-4 space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">Weekly Schedule</h2>
          <p className="text-xs text-slate-500">Tap a day to view assigned classes</p>
        </div>
        <button
          onClick={refresh}
          disabled={loading}
          className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        </button>
      </div>

      {/* Horizontal Swipeable Day Selector Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {DAYS.map((day) => {
          const isSelected = selectedDay === day;
          const isToday = day === today;
          return (
            <button
              key={day}
              type="button"
              onClick={() => setSelectedDay(day)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold shrink-0 transition-all flex items-center gap-1.5 ${
                isSelected
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>{day.slice(0, 3)}</span>
              {isToday && (
                <span className={`text-[9px] px-1 py-0.2 rounded-full font-extrabold ${
                  isSelected ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-700'
                }`}>
                  Today
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 68px Compact Class Cards */}
      <div className="space-y-2 pt-1">
        {dayClasses.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 rounded-2xl text-xs text-slate-400">
            No classes scheduled for {selectedDay}.
          </div>
        ) : (
          dayClasses.map((cls, idx) => {
            const courseId = cls.course_id || cls.id || cls.session_id;
            const isLive = sessionStatus === 'ACTIVE' && (
              activeSession?.course_id === courseId ||
              activeSession?.id === courseId ||
              activeSession?.session_db_id === courseId ||
              activeSession?.session_id === courseId
            );
            const isStarting = startingId === (cls.session_id || cls.id);

            return (
              <div
                key={cls.id || cls.session_id || idx}
                className={`min-h-[68px] p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                  isLive
                    ? 'border-emerald-400 bg-emerald-50/80 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {cls.subject || cls.course_name}
                    </p>
                    <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                      {cls.section}
                    </span>
                    {isLive && (
                      <span className="text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-800">
                        Live
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 mt-1 text-[10px] text-slate-400 font-mono">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3 h-3 text-blue-600" />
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

                <div className="shrink-0 flex items-center gap-1.5">
                  {isLive ? (
                    <button
                      onClick={() => handleStopSession(cls)}
                      disabled={isStarting}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-sm transition-all"
                      title="Conclude / End Live Session"
                    >
                      {isStarting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <>
                          <Square className="w-3 h-3 fill-white" />
                          <span>End</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleStartSession(cls)}
                      disabled={isStarting || sessionStatus === 'ACTIVE'}
                      className="p-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white transition-all shadow-xs disabled:opacity-40"
                      title="Start Live Session"
                    >
                      {isStarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export default MobileSchedule;
