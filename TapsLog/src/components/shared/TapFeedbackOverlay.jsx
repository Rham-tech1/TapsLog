/**
 * TapFeedbackOverlay.jsx — Floating Glassmorphism Tap HUD Overlay
 *
 * Displays instant, rich visual feedback upon NFC or manual tap:
 * - Student Full Name
 * - Monospace Student ID Number
 * - Course Section & Academic Program
 * - Dynamic Status Badge (PRESENT, LATE, TIME OUT, COOLDOWN, REJECTED)
 * - Exact Scan Timestamp
 * - Frosted glass aesthetic with soft glowing ambient pulse
 * - Non-blocking pointer events (never causes screen freeze / blank screen)
 */

import { useAppStore } from '../../store/useAppStore';
import { cn } from '../../lib/utils';
import {
  CheckCircle2,
  Clock,
  LogOut,
  AlertTriangle,
  XCircle,
  IdCard,
  UserCheck,
  ShieldAlert
} from 'lucide-react';

const STATUS_THEMES = {
  PRESENT: {
    border: 'border-emerald-400/40',
    bg: 'bg-emerald-950/40',
    glow: 'from-emerald-500/20 via-teal-500/10 to-transparent',
    badgeBg: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30',
    badgeText: 'TIME IN · PRESENT',
    icon: CheckCircle2,
    iconColor: 'text-emerald-400',
    pulseColor: 'bg-emerald-400',
  },
  LATE: {
    border: 'border-amber-400/40',
    bg: 'bg-amber-950/40',
    glow: 'from-amber-500/20 via-orange-500/10 to-transparent',
    badgeBg: 'bg-amber-500/20 text-amber-300 border-amber-400/30',
    badgeText: 'TIME IN · LATE',
    icon: Clock,
    iconColor: 'text-amber-400',
    pulseColor: 'bg-amber-400',
  },
  COMPLETED: {
    border: 'border-blue-400/40',
    bg: 'bg-blue-950/40',
    glow: 'from-blue-500/20 via-indigo-500/10 to-transparent',
    badgeBg: 'bg-blue-500/20 text-blue-300 border-blue-400/30',
    badgeText: 'DISMISSED · TIME OUT',
    icon: LogOut,
    iconColor: 'text-blue-400',
    pulseColor: 'bg-blue-400',
  },
  COOLDOWN: {
    border: 'border-orange-400/40',
    bg: 'bg-slate-900/60',
    glow: 'from-orange-500/20 via-amber-500/10 to-transparent',
    badgeBg: 'bg-orange-500/20 text-orange-300 border-orange-400/30',
    badgeText: 'ANTI-SPAM COOLDOWN',
    icon: ShieldAlert,
    iconColor: 'text-orange-400',
    pulseColor: 'bg-orange-400',
  },
  REJECTED: {
    border: 'border-rose-400/40',
    bg: 'bg-rose-950/40',
    glow: 'from-rose-500/20 via-red-500/10 to-transparent',
    badgeBg: 'bg-rose-500/20 text-rose-300 border-rose-400/30',
    badgeText: 'TAP REJECTED',
    icon: XCircle,
    iconColor: 'text-rose-400',
    pulseColor: 'bg-rose-400',
  },
};

export function TapFeedbackOverlay() {
  const tapFeedback = useAppStore((s) => s.tapFeedback);
  if (!tapFeedback) return null;

  // Determine feedback normalized payload
  let data = {};
  if (typeof tapFeedback === 'string') {
    if (tapFeedback === 'success') {
      data = { status: 'PRESENT', type: 'success' };
    } else if (tapFeedback === 'warning') {
      data = { status: 'LATE', type: 'warning' };
    } else {
      data = { status: 'REJECTED', type: 'error' };
    }
  } else {
    data = tapFeedback;
  }

  const statusKey = (data.status || (data.type === 'error' ? 'REJECTED' : 'PRESENT')).toUpperCase();
  const theme = STATUS_THEMES[statusKey] || STATUS_THEMES.PRESENT;
  const Icon = theme.icon;

  // Determine identity label: faculty vs student
  const isFaculty = (data.role || '').toUpperCase() === 'TEACHER' || (data.role || '').toUpperCase() === 'FACULTY';
  const defaultLabel = isFaculty ? 'Faculty Identity Verified' : 'Student Identity Verified';
  const rawStudent = typeof data.student === 'object'
    ? (data.student?.full_name || data.student?.name || null)
    : data.student;
  const studentName = rawStudent || (statusKey === 'REJECTED' ? 'Unrecognized Card' : defaultLabel);
  const studentId = typeof data.student_id === 'object'
    ? (data.student_id?.student_id || null)
    : (data.student_id || data.card_uid);
  const section = typeof data.section === 'object' ? null : data.section;
  const program = typeof data.program === 'object' ? null : data.program;
  const displayMessage = typeof data.message === 'object' ? null : data.message;
  const timestamp = data.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  return (
    <div className="fixed inset-0 z-[9999] pointer-events-none flex items-center justify-center p-4">
      <div
        className={cn(
          'w-full max-w-sm rounded-3xl backdrop-blur-xl border p-5 shadow-2xl relative overflow-hidden text-white',
          'animate-in fade-in zoom-in-95 duration-200 pointer-events-auto',
          'bg-slate-950/85',
          theme.border
        )}
      >
        {/* Soft Ambient Radial Glow */}
        <div
          className={cn(
            'absolute inset-0 bg-gradient-to-br pointer-events-none opacity-50',
            theme.glow
          )}
        />

        <div className="relative z-10 space-y-4">
          {/* Top Status Header */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="relative">
                <span className={cn('w-2 h-2 rounded-full absolute -top-0.5 -right-0.5 animate-ping', theme.pulseColor)} />
                <span className={cn('w-2 h-2 rounded-full block', theme.pulseColor)} />
              </div>
              <span
                className={cn(
                  'text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full border',
                  theme.badgeBg
                )}
              >
                {theme.badgeText}
              </span>
            </div>

            <span className="text-[11px] font-mono text-slate-400">
              {timestamp}
            </span>
          </div>

          {/* Student Info Box */}
          <div className="flex items-start gap-3.5 pt-1">
            <div className={cn('w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-white/10 bg-white/5', theme.iconColor)}>
              <Icon className="w-6 h-6 animate-pulse" />
            </div>

            <div className="min-w-0 flex-1">
              <h4 className="text-base font-bold text-white truncate tracking-tight">
                {studentName}
              </h4>

              {studentId && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <IdCard className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-xs font-mono font-semibold text-slate-300">
                    {studentId}
                  </span>
                </div>
              )}

              {(section || program) && (() => {
                // Show only ONE primary badge (program/department).
                // Show section as a second pill ONLY if it's genuinely different
                // (e.g. "3-A" vs "BS Information Technology") — not just a duplicate.
                const primaryLabel = program || section;
                const sectionLabel = (section && section !== program) ? section : null;
                return (
                  <div className="flex items-center gap-2 mt-1.5">
                    {primaryLabel && (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/10 text-slate-200 truncate max-w-[160px]">
                        {primaryLabel}
                      </span>
                    )}
                    {sectionLabel && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-500/20 text-blue-300 border border-blue-400/20">
                        {sectionLabel}
                      </span>
                    )}
                  </div>
                );
              })()}

              {displayMessage && (
                <p className="text-xs text-slate-300 mt-1 italic">
                  {displayMessage}
                </p>
              )}
            </div>
          </div>

          {/* Bottom Countdown Ribbon */}
          <div className="w-full bg-white/10 h-1 rounded-full overflow-hidden">
            <div className={cn('h-full w-full animate-progress-fast', theme.pulseColor)} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default TapFeedbackOverlay;
