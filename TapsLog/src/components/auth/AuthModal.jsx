/**
 * AuthModal.jsx — University of Assumption Institutional Single Login & NFC Portal
 *
 * - Single Unified Login: Accepts Institutional Email, Student ID Number, or Faculty Employee ID.
 * - Dual Authentication Modes:
 *     1. Standard Credentials (ID/Email + Password with visibility toggle)
 *     2. Instant Physical 1-Tap NFC Card Login (Web NFC or USB reader fallback via POST /api/auth/nfc-login)
 * - Automatic Role-Based Routing upon successful login (Student -> Student Portal, Teacher -> Command Center, Admin -> Admin Portal)
 * - Retains Self-Registration with NFC Card Locking for onboarding new students and faculty.
 */

import { useState, useEffect } from 'react';
import { useAppStore } from '../../store/useAppStore';
import { loginUser, loginWithNfc, registerUser } from '../../api/authService';
import { useWebNFC } from '../../hooks/useWebNFC';
import { playBeep } from '../../lib/utils';
import {
  ScanLine,
  GraduationCap,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  IdCard,
  Sparkles,
  Wifi,
  School,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  Radio,
  AlertTriangle,
  CreditCard
} from 'lucide-react';

const ALLOWED_DOMAIN = '@ua.edu.ph';

export function AuthModal() {
  const setUser = useAppStore((s) => s.setUser);
  const setCurrentView = useAppStore((s) => s.setCurrentView);
  const setStudentView = useAppStore((s) => s.setStudentView);
  const addToast = useAppStore((s) => s.addToast);
  const setTapFeedback = useAppStore((s) => s.setTapFeedback);

  // Views: 'login' (default institutional single card) | 'register'
  const [view, setView] = useState('login');
  const [showPassword, setShowPassword] = useState(false);

  // Login form state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState(null);

  // NFC Quick Login Modal / Manual Entry state
  const [showNfcPrompt, setShowNfcPrompt] = useState(false);
  const [manualNfcUid, setManualNfcUid] = useState('');
  const [nfcLoading, setNfcLoading] = useState(false);

  // Registration state
  const [activeRegRole, setActiveRegRole] = useState('student'); // 'student' | 'teacher'
  const [regForm, setRegForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    studentNumber: '',
    program: 'BS Information Technology',
    yearLevel: '3rd Year',
    facultyId: '',
    department: 'College of Information Technology',
  });
  const [scannedCardUid, setScannedCardUid] = useState('');
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState(null);
  const [privacyConsent, setPrivacyConsent] = useState(false);

  // Web NFC Hook
  const { isSupported: isNfcSupported, isScanning, startScanning, stopScanning } = useWebNFC();

  // Helper: process authenticated user and redirect
  const handleAuthSuccess = (userData, method = 'Credentials') => {
    setUser(userData);
    const role = (userData.role || '').toUpperCase();

    if (role === 'ADMIN') {
      setCurrentView('admin');
    } else if (role === 'TEACHER') {
      setCurrentView('dashboard');
    } else {
      setStudentView('schedule');
    }

    playBeep('success');
    addToast({
      message: `Welcome, ${userData.name || userData.first_name || 'User'}! (${role})`,
      type: 'success'
    });
  };

  // ==========================================================================
  // 1-TAP NFC LOGIN
  // ==========================================================================
  const executeNfcLogin = async (cardUid) => {
    if (!cardUid || !cardUid.trim()) return;
    setNfcLoading(true);
    setLoginError(null);

    try {
      const res = await loginWithNfc(cardUid.trim());
      handleAuthSuccess(res.user, 'NFC Card');
      setShowNfcPrompt(false);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'NFC Card not recognized or registered.';
      setLoginError(msg);
      playBeep('error');
    } finally {
      setNfcLoading(false);
    }
  };

  const handleStartNfcLogin = () => {
    setLoginError(null);
    if (isNfcSupported) {
      startScanning({
        onReading: ({ serialNumber }) => {
          executeNfcLogin(serialNumber);
        },
        onError: (err) => {
          console.warn('[NFC Login]:', err.message);
          addToast({ message: err.message || 'NFC scan failed.', type: 'error' });
        }
      });
    } else {
      // Fallback modal for desktop or devices without Web NFC
      setShowNfcPrompt(true);
    }
  };

  // Auto NFC trigger on register view
  useEffect(() => {
    if (view === 'register' && isNfcSupported && !scannedCardUid) {
      startScanning({
        onReading: ({ serialNumber }) => {
          setScannedCardUid(serialNumber);
          setTapFeedback('success');
          addToast({ message: `Card Tag Detected: ${serialNumber}`, type: 'success' });
        },
        onError: (err) => {
          console.warn('[NFC Register]:', err.message);
        }
      });
    }

    return () => {
      stopScanning();
    };
  }, [view, isNfcSupported, scannedCardUid]);

  // ==========================================================================
  // STANDARD CREDENTIALS LOGIN
  // ==========================================================================
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError(null);

    try {
      const res = await loginUser({
        email: loginIdentifier.trim(), // Backend handles email, student_id, or employee_id
        password: loginPassword,
      });
      handleAuthSuccess(res.user, 'Password');
    } catch (err) {
      const errorMsg = err.response?.data?.error || err.message || 'Login failed. Check your ID/Email and password.';
      setLoginError(errorMsg);
      playBeep('error');
    } finally {
      setLoginLoading(false);
    }
  };

  // ==========================================================================
  // REGISTRATION SUBMIT
  // ==========================================================================
  const handleRegChange = (e) => {
    setRegForm({ ...regForm, [e.target.name]: e.target.value });
    setRegError(null);
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setRegLoading(true);
    setRegError(null);

    if (!regForm.email.toLowerCase().endsWith(ALLOWED_DOMAIN)) {
      setRegError(`Institutional restriction: Email must end with ${ALLOWED_DOMAIN}`);
      setRegLoading(false);
      return;
    }

    if (!scannedCardUid.trim()) {
      setRegError('Hardware identity required: Please scan or enter your physical NFC Card UID.');
      setRegLoading(false);
      return;
    }

    if (!privacyConsent) {
      setRegError('You must agree to the Data Privacy Act consent to complete registration.');
      setRegLoading(false);
      return;
    }

    try {
      const payload = {
        role: activeRegRole.toUpperCase(),
        email: regForm.email.trim(),
        password: regForm.password,
        first_name: regForm.firstName.trim(),
        last_name: regForm.lastName.trim(),
        card_uid: scannedCardUid.trim(),
        student_number: regForm.studentNumber.trim(),
        program: regForm.program,
        year_level: regForm.yearLevel,
        employee_id: regForm.facultyId.trim(),
        department: regForm.department,
      };

      const res = await registerUser(payload);
      handleAuthSuccess(res.user, 'Registration');
    } catch (err) {
      const errorMsg = err.response?.data?.error || err.message || 'Registration failed.';
      setRegError(errorMsg);
      playBeep('error');
    } finally {
      setRegLoading(false);
    }
  };

  const isHttps = typeof window !== 'undefined' && window.location.protocol === 'https:';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden animate-scale-up">
        {/* Brand Banner Header - UA Theme */}
        <div className="p-6 bg-gradient-to-br from-blue-900 via-indigo-900 to-slate-900 text-white relative">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center text-white backdrop-blur-md shadow-inner">
                <ScanLine className="w-6 h-6 text-blue-300" />
              </div>
              <div>
                <h2 className="text-base font-extrabold tracking-tight flex items-center gap-1.5">
                  TapsLog
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/30 text-blue-200 border border-blue-400/30">
                    UA PORTAL
                  </span>
                </h2>
                <p className="text-[11px] text-blue-200 font-medium">University of Assumption · Smart NFC Attendance</p>
              </div>
            </div>
            <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" title="System Live" />
          </div>
        </div>

        {/* ================================================================== */}
        {/* VIEW 1: INSTITUTIONAL SINGLE LOGIN CARD                            */}
        {/* ================================================================== */}
        {view === 'login' && (
          <div className="p-6 space-y-4">
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-800">Sign in to your account</h3>
              <p className="text-xs text-slate-500">
                Use your Institutional ID number, official email, or tap your physical NFC Card.
              </p>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            {/* Quick 1-Tap NFC Login Hero Button */}
            <button
              type="button"
              onClick={handleStartNfcLogin}
              disabled={loginLoading || nfcLoading}
              className={`w-full py-3 px-4 rounded-2xl border-2 transition-all flex items-center justify-between group ${
                isScanning
                  ? 'border-emerald-500 bg-emerald-50 text-emerald-800 animate-pulse'
                  : 'border-blue-200 bg-blue-50/70 hover:bg-blue-100/70 hover:border-blue-400 text-blue-900'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105 ${
                  isScanning ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white shadow-xs'
                }`}>
                  <Radio className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <p className="text-xs font-bold leading-tight">
                    {isScanning ? 'Scanning for Card...' : 'Tap NFC ID Card to Sign In'}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {isScanning ? 'Hold physical card to device' : 'Instant 1-tap card authentication'}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold text-blue-600 group-hover:translate-x-0.5 transition-transform">
                Tap →
              </span>
            </button>

            {/* Divider */}
            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="flex-shrink mx-3 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                or sign in with password
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            {/* Credentials Form */}
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">
                  User ID / Institutional Email
                </label>
                <input
                  type="text"
                  required
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder="e.g. 2024001136 or user@ua.edu.ph"
                  className="input-field text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Password</label>
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="input-field text-xs pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loginLoading}
                className="btn-primary w-full text-xs py-2.5 flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 font-bold"
              >
                {loginLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Sign In to TapsLog'}
              </button>
            </form>

            {/* Bottom Registration Link */}
            <div className="pt-3 border-t border-slate-100 text-center">
              <p className="text-xs text-slate-500">
                New student or faculty?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setView('register');
                    setLoginError(null);
                  }}
                  className="text-blue-700 font-bold hover:underline inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Register & lock your NFC Card
                </button>
              </p>
            </div>
          </div>
        )}

        {/* ================================================================== */}
        {/* VIEW 2: SELF-REGISTRATION & HARDWARE CARD LOCKING                   */}
        {/* ================================================================== */}
        {view === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="p-6 space-y-3.5 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-1 border-b border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setView('login');
                  setRegError(null);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
              </button>
              <div className="flex gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setActiveRegRole('student')}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all ${
                    activeRegRole === 'student' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Student
                </button>
                <button
                  type="button"
                  onClick={() => setActiveRegRole('teacher')}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all ${
                    activeRegRole === 'teacher' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  Faculty
                </button>
              </div>
            </div>

            {regError && (
              <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-600 text-xs flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{regError}</span>
              </div>
            )}

            {/* Demographics */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">First Name</label>
                <input
                  type="text"
                  required
                  name="firstName"
                  value={regForm.firstName}
                  onChange={handleRegChange}
                  placeholder="Juan"
                  className="input-field text-xs"
                />
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Last Name</label>
                <input
                  type="text"
                  required
                  name="lastName"
                  value={regForm.lastName}
                  onChange={handleRegChange}
                  placeholder="Dela Cruz"
                  className="input-field text-xs"
                />
              </div>
            </div>

            {/* Role specific ID */}
            {activeRegRole === 'student' ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Student Number</label>
                    <input
                      type="text"
                      required
                      name="studentNumber"
                      value={regForm.studentNumber}
                      onChange={handleRegChange}
                      placeholder="2024001136"
                      className="input-field text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Year Level</label>
                    <select
                      name="yearLevel"
                      value={regForm.yearLevel}
                      onChange={handleRegChange}
                      className="input-field text-xs"
                    >
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">College / Department</label>
                  <select
                    name="department"
                    value={regForm.department}
                    onChange={handleRegChange}
                    className="input-field text-xs"
                  >
                    <option value="College of Information Technology">College of Information Technology</option>
                  </select>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Faculty / Employee ID</label>
                  <input
                    type="text"
                    required
                    name="facultyId"
                    value={regForm.facultyId}
                    onChange={handleRegChange}
                    placeholder="FAC-TESTING"
                    className="input-field text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Department</label>
                  <input
                    type="text"
                    required
                    name="department"
                    value={regForm.department}
                    onChange={handleRegChange}
                    placeholder="College of Information Technology"
                    className="input-field text-xs"
                  />
                </div>
              </div>
            )}

            {/* Email & Password */}
            <div className="space-y-2">
              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">
                  Institutional Email ({ALLOWED_DOMAIN})
                </label>
                <input
                  type="email"
                  required
                  name="email"
                  value={regForm.email}
                  onChange={handleRegChange}
                  placeholder={`username${ALLOWED_DOMAIN}`}
                  className="input-field text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-semibold text-slate-700 block mb-0.5">Set Password</label>
                <input
                  type="password"
                  required
                  name="password"
                  value={regForm.password}
                  onChange={handleRegChange}
                  placeholder="Set account password"
                  className="input-field text-xs"
                />
              </div>
            </div>

            {/* Hardware NFC Tap to Lock */}
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <IdCard className="w-4 h-4 text-blue-600" />
                  Physical NFC Card Lock ({activeRegRole === 'teacher' ? 'Faculty ID' : 'Student ID'})
                </span>
                {isNfcSupported ? (
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${
                    isScanning ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-blue-50 text-blue-700 border border-blue-200'
                  }`}>
                    <span className={`w-1.5 h-1.5 rounded-full ${isScanning ? 'bg-emerald-500 animate-ping' : 'bg-blue-500'}`} />
                    {isScanning ? 'NFC Ready' : 'Web NFC'}
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                    USB Reader / Manual
                  </span>
                )}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={scannedCardUid}
                  onChange={(e) => setScannedCardUid(e.target.value.toUpperCase())}
                  placeholder="Enter or tap Card UID (e.g. 65499D00)"
                  className="input-field font-mono text-xs flex-1 uppercase font-bold text-slate-900 bg-white"
                />
              </div>

              <p className="text-[10px] text-slate-500">
                1 physical card locks immutably to your {activeRegRole === 'teacher' ? 'Faculty' : 'Student'} profile.
              </p>
            </div>

            {/* Data Privacy Act of the Philippines (RA 10173) Consent */}
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privacyConsent}
                  onChange={e => setPrivacyConsent(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-blue-400 text-blue-600 focus:ring-blue-500 shrink-0 cursor-pointer"
                />
                <span className="text-[11px] text-blue-800 leading-relaxed">
                  <span className="font-bold">Data Privacy Consent (RA 10173) —</span> I hereby agree and consent to the collection and processing of my personal data solely for academic attendance monitoring and identity verification within the University of Assumption. My personal information will not be disclosed to the public and is protected under the Data Privacy Act of the Philippines.
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={regLoading || !privacyConsent}
              className="btn-primary w-full text-xs py-2.5 flex items-center justify-center gap-1.5 bg-blue-700 hover:bg-blue-800 font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {regLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Complete Registration & Lock Card'}
            </button>          </form>
        )}

        {/* NFC Manual Tap / USB Reader Modal Dialog */}
        {showNfcPrompt && (
          <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-sm bg-white rounded-2xl p-5 shadow-2xl border border-slate-100 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                    <Radio className="w-4 h-4" />
                  </div>
                  <h4 className="text-xs font-bold text-slate-900">Card Reader / Manual UID</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setShowNfcPrompt(false)}
                  className="text-slate-400 hover:text-slate-700 text-xs"
                >
                  ✕
                </button>
              </div>

              <p className="text-xs text-slate-600">
                Hold your physical NFC Card to your connected USB reader or input your card UID below:
              </p>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  executeNfcLogin(manualNfcUid);
                }}
                className="space-y-3"
              >
                <input
                  type="text"
                  autoFocus
                  required
                  value={manualNfcUid}
                  onChange={(e) => setManualNfcUid(e.target.value.toUpperCase())}
                  placeholder="e.g. 65:49:9D:00 or hex UID"
                  className="input-field text-xs font-mono uppercase font-bold"
                />

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNfcPrompt(false)}
                    className="btn-ghost flex-1 text-xs py-2"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={nfcLoading}
                    className="btn-primary flex-1 text-xs py-2 bg-blue-700 hover:bg-blue-800 font-bold flex items-center justify-center gap-1"
                  >
                    {nfcLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Authenticate Tap'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default AuthModal;
