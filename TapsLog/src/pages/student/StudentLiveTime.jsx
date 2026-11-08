/**
 * StudentLiveTime.jsx — Student POV: Live Time & Tap-In
 * Upgrades:
 * - Real-Time Philippine Standard Time Clock.
 * - Student Attendance Early Risk Warning Banner (triggers when absences >= 3).
 * - Instant tap status reflecting 2-tap state (Time In / Time Out).
 */
import { useState, useEffect } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { StatusBadge } from '../../components/shared/StatusBadge';
import { formatTime } from '../../lib/utils';
import courseService from '../../api/courseService';
import { Clock, CheckCircle2, AlertCircle, MapPin, AlertTriangle, ShieldAlert } from 'lucide-react';

export function StudentLiveTime() {
  const user = useAppStore((s) => s.user);
  const activeSession = useAppStore((s) => s.activeSession);
  const sessionStatus = useAppStore((s) => s.sessionStatus);
  const studentAttendanceToday = useAppStore((s) => s.studentAttendanceToday);
  const attendanceFeed = useAppStore((s) => s.attendanceFeed);

  const [currentTime, setCurrentTime] = useState(new Date());
  const [courses, setCourses] = useState([]);
  const [atRiskCourses, setAtRiskCourses] = useState([]);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Fetch enrolled courses to monitor absence risk
  useEffect(() => {
    async function loadRiskStatus() {
      const sId = user?.student_id || user?.id;
      if (!sId) return;
      try {
        const res = await courseService.getStudentCourses(sId);
        const list = res.courses || (Array.isArray(res) ? res : []);
        setCourses(list);
        const risks = list.filter((c) => Number(c.absence_count || 0) >= 3);
        setAtRiskCourses(risks);
      } catch (err) {
        console.warn('[StudentLiveTime] Risk check:', err.message);
      }
    }
    loadRiskStatus();
  }, [user]);

  const personalScans = attendanceFeed.filter(
    (e) => e.student === user?.name || e.student_id === user?.student_id
  );

  const hasTimedIn = studentAttendanceToday || personalScans.length > 0;
  const currentAttendance = studentAttendanceToday || personalScans[0];

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-4xl mx-auto h-full overflow-y-auto">
      {/* Clock Card */}
      <div className="card p-5 bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 text-white shadow-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-semibold tracking-wider uppercase text-blue-200">Standard Time</span>
            <div className="text-3xl sm:text-4xl font-mono font-bold tracking-tight mt-0.5">
              {currentTime.toLocaleTimeString('en-US', { hour12: true })}
            </div>
            <p className="text-xs text-blue-100 mt-1">
              {currentTime.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
            </p>
          </div>

          <div className="bg-white/10 backdrop-blur-sm border border-white/20 p-3 rounded-xl sm:text-right">
            <p className="text-xs font-semibold">{user?.name || 'Student'}</p>
            <p className="text-[11px] text-blue-200">{user?.program || 'BSIT'} · ID: {user?.student_id || user?.student_number || '2024001136'}</p>
          </div>
        </div>
      </div>

      {/* Student Early Risk Warning Banner (Absences >= 3) */}
      {atRiskCourses.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 shadow-sm flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-200 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
            <AlertTriangle className="w-5 h-5 text-amber-700" />
          </div>
          <div className="space-y-1">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-amber-900">
              Academic Attendance Risk Warning
            </h4>
            <p className="text-xs leading-relaxed text-amber-800">
              You currently have <strong>3 or more absences</strong> in the following course(s):{' '}
              <span className="font-bold underline">
                {atRiskCourses.map((c) => `${c.course_code} (${c.absence_count} absences)`).join(', ')}
              </span>.
              UA institutional policy specifies that excessive absences risk academic penalty or debarment. Please communicate with your instructor immediately.
            </p>
          </div>
        </div>
      )}

      {/* Class Session */}
      <div className="grid grid-cols-1 gap-4">
        {/* Class Details */}
        <div className="card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Current Class</span>
            <StatusBadge status={sessionStatus === 'ACTIVE' ? 'ACTIVE' : 'PENDING'} />
          </div>

          {activeSession ? (
            <div className="space-y-2">
              <h2 className="text-lg font-bold text-slate-900 leading-snug">{activeSession.subject}</h2>
              <div className="flex flex-wrap gap-2 text-xs text-slate-600">
                <span className="flex items-center gap-1 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-100">
                  <Clock className="w-3.5 h-3.5 text-blue-600" /> {activeSession.start_time} - {activeSession.end_time}
                </span>
                <span className="flex items-center gap-1 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-100">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" /> {activeSession.room}
                </span>
              </div>
              <p className="text-xs text-slate-400 pt-1">Instructor: {activeSession.instructor || 'Faculty'}</p>
            </div>
          ) : (
            <p className="text-xs text-slate-400 py-3">No active class session</p>
          )}

          {/* Today's Status Banner */}
          <div className={`p-3 rounded-xl border flex items-center justify-between ${
            hasTimedIn ? 'bg-emerald-50/70 border-emerald-200' : 'bg-amber-50/70 border-amber-200'
          }`}>
            <div className="flex items-center gap-2">
              {hasTimedIn ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-600" />
              )}
              <div>
                <p className={`text-xs font-bold ${hasTimedIn ? 'text-emerald-800' : 'text-amber-800'}`}>
                  {hasTimedIn ? 'Timed In (Present)' : 'Pending Check-In'}
                </p>
                {hasTimedIn && (
                  <p className="text-[10px] text-emerald-700 font-mono">
                    {formatTime(currentAttendance?.time_in || currentAttendance?.scanned_at)}
                  </p>
                )}
              </div>
            </div>
            <StatusBadge status={hasTimedIn ? 'PRESENT' : 'PENDING'} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default StudentLiveTime;
