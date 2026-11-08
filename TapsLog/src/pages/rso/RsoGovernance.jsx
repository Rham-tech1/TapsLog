/**
 * RsoGovernance.jsx - Full RSO Governance & Event Attendance Portal
 * Upgrades:
 * - Faculty Adviser dropdown populated from GET /api/rso/faculty-list ([Teacher Name] — [Department]).
 * - Removed Advisor Passcode requirement from Create RSO modal.
 * - Added Adviser Digital Seal verification (POST /api/rso/events/:id/sign-seal).
 * - Added RSO Event Turnout Excel export with student section and year level.
 */
import React, { useState, useEffect } from 'react';
import {
  Award, Users, Calendar, Download, Plus, Radio,
  Clock, MapPin, CheckCircle2, AlertCircle, ShieldAlert, Loader2, X,
  UserCheck, Trash2, GraduationCap, Shield, RefreshCw, ChevronRight,
  Crown, Layers, Star, Settings, ShieldCheck, FileSpreadsheet, Archive
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import rsoService from '../../api/rsoService';
import reportService from '../../api/reportService';
import { useWebNFC } from '../../hooks/useWebNFC';
import { HierarchyTree } from '../../components/rso/HierarchyTree';

function format12Hour(timeStr) {
  if (!timeStr) return '';
  const parts = String(timeStr).split(':');
  if (parts.length < 2) return timeStr;
  let h = parseInt(parts[0], 10);
  const m = parts[1];
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${ampm}`;
}

function formatEventTimeRange(start, end) {
  if (!start && !end) return '';
  const s = format12Hour(start) || 'TBA';
  if (!end) return s;
  const e = format12Hour(end);
  return `${s} - ${e}`;
}

function formatDate(dateStr) {
  if (!dateStr) return 'TBA';
  return new Date(dateStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function RsoGovernance() {
  const user = useAppStore((s) => s.user);
  const addToast = useAppStore((s) => s.addToast);
  const setGlobalTapFeedback = useAppStore((s) => s.setTapFeedback);

  const role = (user?.role || '').toUpperCase();
  const isAdmin = role === 'ADMIN';
  const isTeacher = role === 'TEACHER';

  // ── Core State ──
  const [organizations, setOrganizations] = useState([]);
  const [selectedRso, setSelectedRso] = useState(null);
  const [activeTab, setActiveTab] = useState('hierarchy');
  const [hierarchy, setHierarchy] = useState([]);
  const [positions, setPositions] = useState([]);
  const [usePositions, setUsePositions] = useState(false);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [hierarchyLoading, setHierarchyLoading] = useState(false);

  // ── Admin: Create RSO Modal ──
  const [showCreateRsoModal, setShowCreateRsoModal] = useState(false);
  const [rsoForm, setRsoForm] = useState({ name: '', abbreviation: '', description: '', department: 'College of Information Technology' });
  const [submittingRso, setSubmittingRso] = useState(false);

  // ── Admin: Assign Advisor Modal ──
  const [showAssignAdvisorModal, setShowAssignAdvisorModal] = useState(false);
  const [facultyList, setFacultyList] = useState([]);
  const [loadingFaculty, setLoadingFaculty] = useState(false);
  const [selectedFacultyId, setSelectedFacultyId] = useState('');
  const [assigningAdvisor, setAssigningAdvisor] = useState(false);

  // ── Admin: Delete RSO Confirm ──
  const [showDeleteRsoConfirm, setShowDeleteRsoConfirm] = useState(false);
  const [deletingRso, setDeletingRso] = useState(false);

  // ── Admin: Unassign Advisor ──
  const [unassigningAdvisor, setUnassigningAdvisor] = useState(false);

  // ── Create Event Modal ──
  const [showCreateEventModal, setShowCreateEventModal] = useState(false);
  const [showUnassignAdvisorConfirm, setShowUnassignAdvisorConfirm] = useState(false);
  const [selectedRosterEvent, setSelectedRosterEvent] = useState(null);
  const [rosterData, setRosterData] = useState([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterFilter, setRosterFilter] = useState('ALL');
  const [eventForm, setEventForm] = useState({
    name: '', description: '',
    event_date: new Date().toISOString().slice(0, 10),
    event_time: '13:00', end_time: '17:00',
    target_department: 'College of Information Technology',
    target_year_level: 'All Year Levels',
    location: 'St. Thomas Hall',
  });
  const [scannerModalEvent, setScannerModalEvent] = useState(null);
  const { isSupported: isNfcSupported, startScanning, stopScanning } = useWebNFC();

  // ── NFC Terminal State ──
  const [selectedEventForTerminal, setSelectedEventForTerminal] = useState(null);
  const [cardUidInput, setCardUidInput] = useState('');
  const [tapLogs, setTapLogs] = useState([]);
  const [tapFeedback, setTapFeedback] = useState(null);
  const [sealingEventId, setSealingEventId] = useState(null);
  const [eventTab, setEventTab] = useState('active'); // 'active' | 'archived'
  const [archivingEventId, setArchivingEventId] = useState(null);

  const handleToggleArchiveEvent = async (evt) => {
    setArchivingEventId(evt.id);
    try {
      const res = await rsoService.toggleArchiveEvent(evt.id);
      if (res.success) {
        if (addToast) addToast({ message: res.message, type: 'success' });
        await loadEvents(selectedRso.id);
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to update event archive status.', type: 'error' });
    } finally {
      setArchivingEventId(null);
    }
  };
  const [cooldownRemaining, setCooldownRemaining] = useState(null);

  useEffect(() => {
    if (cooldownRemaining === null || cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining((prev) => {
        if (!prev || prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  // ── Lifecycle ──
  useEffect(() => { loadOrganizations(); }, []);

  // Auto-scan Web NFC when scanner modal is opened
  useEffect(() => {
    if (scannerModalEvent && isNfcSupported) {
      startScanning({
        onReading: ({ serialNumber }) => {
          handleEventScanCard(serialNumber);
        },
        onError: (err) => {
          console.warn('[Event NFC Scan Error]:', err.message);
        }
      });
    } else {
      stopScanning();
    }
    return () => { stopScanning(); };
  }, [scannerModalEvent, isNfcSupported]);

  useEffect(() => {
    if (selectedRso?.id) {
      loadHierarchy(selectedRso.id);
      loadEvents(selectedRso.id);
    }
  }, [selectedRso?.id]);

  const loadOrganizations = async () => {
    try {
      setLoading(true);
      const res = await rsoService.getRsoList();
      if (res.success) {
        let orgs = res.organizations || [];
        if (isTeacher) {
          orgs = orgs.filter(org =>
            org.advisor_email === user?.email ||
            org.advisor_id === user?.id
          );
        }
        setOrganizations(orgs);
        if (orgs.length > 0 && !selectedRso) {
          setSelectedRso(orgs[0]);
        }
      }
    } catch (err) {
      console.error('[RSO List Error]:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadHierarchy = async (rsoId) => {
    try {
      setHierarchyLoading(true);
      const posRes = await rsoService.getPositions(rsoId);
      if (posRes.success && posRes.positions && posRes.positions.length > 0) {
        setPositions(posRes.positions);
        setUsePositions(true);
        return;
      }
      setUsePositions(false);
      const res = await rsoService.getHierarchy(rsoId);
      if (res.success) setHierarchy(res.hierarchy || []);
    } catch (err) {
      console.error('[Hierarchy Error]:', err);
    } finally {
      setHierarchyLoading(false);
    }
  };

  const loadEvents = async (rsoId) => {
    try {
      const res = await rsoService.getRsoEvents(rsoId);
      if (res.success) setEvents(res.events || []);
    } catch (err) {
      console.error('[Events Error]:', err);
    }
  };

  const handleSeedPositions = async () => {
    if (!selectedRso?.id) return;
    try {
      const res = await rsoService.seedPositions(selectedRso.id);
      if (res.success) {
        await loadHierarchy(selectedRso.id);
        setUsePositions(true);
        if (addToast) addToast({ message: 'Default positions seeded successfully.', type: 'success' });
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to seed positions.', type: 'error' });
    }
  };

  const handleCreateRso = async () => {
    if (!rsoForm.name || !rsoForm.abbreviation) return;
    try {
      setSubmittingRso(true);
      const res = await rsoService.createRso({
        name: rsoForm.name,
        abbreviation: rsoForm.abbreviation,
        description: rsoForm.description,
        department: rsoForm.department || 'All Departments',
      });
      if (res.success) {
        if (addToast) addToast({ message: `${rsoForm.name} created successfully.`, type: 'success' });
        setShowCreateRsoModal(false);
        setRsoForm({ name: '', abbreviation: '', description: '' });
        await loadOrganizations();
      }
    } catch (err) {
      if (addToast) addToast({ message: err?.response?.data?.message || 'Failed to create RSO.', type: 'error' });
    } finally {
      setSubmittingRso(false);
    }
  };

  const handleLoadFaculty = async () => {
    try {
      setLoadingFaculty(true);
      const res = await rsoService.getFacultyList();
      if (res.success) {
        setFacultyList(res.faculty || res.teachers || []);
      }
    } catch (err) {
      console.error('[Faculty Load Error]:', err);
    } finally {
      setLoadingFaculty(false);
    }
  };

  const handleAssignAdvisor = async () => {
    if (!selectedFacultyId) return;
    try {
      setAssigningAdvisor(true);
      const res = await rsoService.assignAdvisor(selectedRso.id, selectedFacultyId);
      if (res.success) {
        if (addToast) addToast({ message: res.message || 'Advisor assigned.', type: 'success' });
        setShowAssignAdvisorModal(false);
        setSelectedFacultyId('');
        await loadOrganizations();
        await loadHierarchy(selectedRso.id);
      }
    } catch (err) {
      if (addToast) addToast({ message: err?.response?.data?.message || 'Failed to assign advisor.', type: 'error' });
    } finally {
      setAssigningAdvisor(false);
    }
  };

  const handleUnassignAdvisor = async () => {
    if (!selectedRso?.id) return;
    try {
      setUnassigningAdvisor(true);
      const res = await rsoService.unassignAdvisor(selectedRso.id);
      if (res.success) {
        if (addToast) addToast({ message: 'Faculty adviser unassigned.', type: 'success' });
        setShowUnassignAdvisorConfirm(false);
        await loadOrganizations();
        await loadHierarchy(selectedRso.id);
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to unassign advisor.', type: 'error' });
    } finally {
      setUnassigningAdvisor(false);
    }
  };

  const handleOpenRoster = async (evt) => {
    setSelectedRosterEvent(evt);
    setLoadingRoster(true);
    setRosterSearch('');
    setRosterFilter('ALL');
    try {
      const res = await rsoService.getEventRoster(evt.id);
      if (res.success && res.roster) {
        setRosterData(res.roster);
      } else {
        setRosterData([]);
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to load event roster.', type: 'error' });
      setRosterData([]);
    } finally {
      setLoadingRoster(false);
    }
  };

  const handleDeleteRso = async () => {
    if (!selectedRso?.id) return;
    try {
      setDeletingRso(true);
      const res = await rsoService.deleteRso(selectedRso.id);
      if (res.success) {
        if (addToast) addToast({ message: res.message || 'RSO deleted.', type: 'success' });
        setShowDeleteRsoConfirm(false);
        setSelectedRso(null);
        await loadOrganizations();
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to delete RSO.', type: 'error' });
    } finally {
      setDeletingRso(false);
    }
  };

  const handleCreateEvent = async () => {
    if (!eventForm.name || !eventForm.event_date) return;
    try {
      const res = await rsoService.createEvent(selectedRso.id, { ...eventForm, created_by: user.id });
      if (res.success) {
        if (addToast) addToast({ message: 'Event created!', type: 'success' });
        setShowCreateEventModal(false);
        setEventForm({ name: '', description: '', event_date: new Date().toISOString().slice(0, 10), event_time: '13:00', location: 'St. Thomas Hall' });
        await loadEvents(selectedRso.id);
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to create event.', type: 'error' });
    }
  };

  const handleSignSealEvent = async (evt) => {
    setSealingEventId(evt.id);
    try {
      const res = await rsoService.signAndSealEvent(evt.id, { user_id: user.id });
      if (res.success) {
        if (addToast) addToast({ message: 'Event attendance turnout verified & digitally sealed by Adviser!', type: 'success' });
        await loadEvents(selectedRso.id);
      }
    } catch (err) {
      if (addToast) addToast({ message: err?.response?.data?.error || 'Failed to seal event.', type: 'error' });
    } finally {
      setSealingEventId(null);
    }
  };

  const handleExportTurnoutExcel = async (evt) => {
    try {
      await reportService.downloadRsoEventExcel(evt.id, selectedRso?.abbreviation || 'RSO');
      if (addToast) addToast({ message: 'Turnout report exported to Excel!', type: 'success' });
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to export turnout Excel.', type: 'error' });
    }
  };

  const handleEventScanCard = async (rawUid) => {
    const uid = (rawUid || cardUidInput || '').trim();
    const targetEvt = scannerModalEvent || selectedEventForTerminal;
    if (!uid || !targetEvt) return;
    try {
      const res = await rsoService.scanEventTap(targetEvt.id, uid);
      const isTimeOut = res.mode === 'TIME_OUT';
      const fb = {
        type: 'success',
        mode: res.mode,
        user: res.user,
        message: res.message || (isTimeOut ? 'Time Out Recorded!' : 'Time In Recorded!')
      };
      setTapFeedback(fb);

      // Trigger floating HUD overlay
      if (setGlobalTapFeedback) {
        setGlobalTapFeedback({
          status: isTimeOut ? 'COMPLETED' : 'PRESENT',
          role: res.user?.role || 'STUDENT',
          student: res.user?.full_name || 'Attendee',
          student_id: res.user?.student_number || res.user?.student_id || uid,
          section: res.user?.section || null,
          program: res.user?.program || 'Extracurricular Attendee',
          message: res.message,
          time: res.time
        });
      }

      setTapLogs(prev => [{
        ...res,
        uid,
        name: res.user?.full_name || 'Attendee',
        mode: res.mode,
        time: res.time || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }, ...prev]);
      if (addToast) addToast({ message: res.message, type: 'success' });
      // Refresh event turnout count in list
      if (!isTimeOut) {
        setEvents(prev => prev.map(e => e.id === targetEvt.id ? { ...e, attendance_count: (e.attendance_count || 0) + 1 } : e));
      }
    } catch (err) {
      const msg = err?.response?.data?.message || 'Card tap verification failed.';
      const errAction = err?.response?.data?.action || err?.response?.data?.mode;
      const isCooldown = errAction === 'COOLDOWN_ACTIVE';
      if (isCooldown) {
        const secs = err?.response?.data?.remainingSecs || 120;
        setCooldownRemaining(secs);
      }

      setTapFeedback({ type: 'error', message: msg, mode: errAction });
      if (setGlobalTapFeedback) {
        setGlobalTapFeedback({
          status: isCooldown ? 'COOLDOWN' : 'REJECTED',
          type: isCooldown ? 'warning' : 'error',
          student: err?.response?.data?.user?.full_name || 'Card Scanner',
          student_id: uid,
          message: msg
        });
      }
      if (addToast) addToast({ message: msg, type: isCooldown ? 'warning' : 'error' });
    } finally {
      setCardUidInput('');
      setTimeout(() => setTapFeedback(null), 4000);
    }
  };

  const handleEventTap = (e) => {
    e.preventDefault();
    handleEventScanCard(cardUidInput);
  };

  const activeEvents = events.filter(e => !e.is_archived);
  const archivedEvents = events.filter(e => e.is_archived);
  const displayEvents = eventTab === 'active' ? activeEvents : archivedEvents;

  const isCurrentAdvisor = selectedRso?.advisor_id === user?.id || selectedRso?.advisor_email === user?.email;
  const canManageHierarchy = isAdmin || isCurrentAdvisor;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl mx-auto h-full overflow-y-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
            <Award className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-base font-bold text-slate-900">RSO Governance</h1>
            <p className="text-xs text-slate-500">Student leadership hierarchy & campus event management</p>
          </div>
        </div>

        {isAdmin && (
          <button
            onClick={() => setShowCreateRsoModal(true)}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold shadow-xs transition"
          >
            <Plus className="w-4 h-4" /> Create RSO
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Left Column: Organization List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Organizations</p>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{organizations.length}</span>
          </div>

          {loading ? (
            <div className="space-y-2 animate-pulse">
              {[1, 2, 3].map(i => <div key={i} className="h-16 rounded-2xl bg-slate-100" />)}
            </div>
          ) : organizations.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-400">
              No RSOs found.
            </div>
          ) : (
            <div className="space-y-2">
              {organizations.map(org => {
                const isSelected = selectedRso?.id === org.id;
                return (
                  <div
                    key={org.id}
                    onClick={() => setSelectedRso(org)}
                    className={`p-3.5 rounded-2xl border transition cursor-pointer ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-blue-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                          {org.abbreviation}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 mt-1 truncate">{org.name}</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          Adviser: {org.advisor_name || 'Unassigned'}
                        </p>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">
                        {org.member_count || 0} mbrs
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Column: Selected RSO Workspace */}
        {selectedRso ? (
          <div className="lg:col-span-3 space-y-4">
            {/* Selected RSO Action Header Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-blue-100 text-blue-800">
                      {selectedRso.abbreviation}
                    </span>
                    <span className="text-xs text-slate-500">{selectedRso.department || 'All Departments'}</span>
                  </div>
                  <h2 className="text-base font-bold text-slate-900 mt-1">{selectedRso.name}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{selectedRso.description || 'No description provided.'}</p>
                </div>

                {/* Adviser Controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {isAdmin && (
                    <>
                      <button
                        onClick={() => { handleLoadFaculty(); setShowAssignAdvisorModal(true); }}
                        className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-semibold border border-blue-200 transition"
                      >
                        {selectedRso.advisor_id ? 'Change Adviser' : 'Assign Adviser'}
                      </button>
                      {selectedRso.advisor_id && (
                        <button
                          onClick={() => setShowUnassignAdvisorConfirm(true)}
                          disabled={unassigningAdvisor}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-600 hover:text-red-600 hover:bg-red-50 text-xs font-semibold transition cursor-pointer"
                        >
                          Unassign
                        </button>
                      )}
                      <button
                        onClick={() => setShowDeleteRsoConfirm(true)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Adviser Tag */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Faculty Adviser:</span>
                <span className="font-bold text-slate-800">
                  {selectedRso.advisor_name || 'No faculty adviser assigned.'}
                </span>
              </div>
            </div>

            {/* Tab Selector — 2 tabs only (NFC Terminal removed) */}
            <div className="flex gap-1 p-1 bg-slate-100 rounded-xl">
              <button
                onClick={() => setActiveTab('hierarchy')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'hierarchy' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Users className="w-3.5 h-3.5" /> Leadership Hierarchy
              </button>
              <button
                onClick={() => setActiveTab('events')}
                className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  activeTab === 'events' ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" /> Campus Events ({events.length})
              </button>
            </div>

            {/* Tab 1: Hierarchy */}
            {activeTab === 'hierarchy' && (
              <div className="space-y-4">
                {hierarchyLoading ? (
                  <div className="p-8 text-center text-xs text-slate-400">Loading leadership hierarchy...</div>
                ) : (
                  <HierarchyTree
                    members={hierarchy}
                    positions={positions}
                    usePositions={usePositions}
                    advisor={selectedRso}
                    rsoId={selectedRso.id}
                    canManage={canManageHierarchy}
                    onRefresh={() => loadHierarchy(selectedRso.id)}
                  />
                )}
              </div>
            )}

            {/* Tab 2: Campus Events */}
            {activeTab === 'events' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Campus Events ({events.length})</p>
                  {(isAdmin || canManageHierarchy) && (
                    <button
                      onClick={() => setShowCreateEventModal(true)}
                      className="flex items-center gap-1 text-[11px] px-3 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-semibold transition"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create Event
                    </button>
                  )}
                </div>

                {/* Active vs Archived Event Filter Tabs */}
                <div className="flex items-center justify-between pb-1">
                  <div className="flex p-0.5 bg-slate-100 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setEventTab('active')}
                      className={`text-[11px] font-bold px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        eventTab === 'active' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Active Events
                    </button>
                    <button
                      type="button"
                      onClick={() => setEventTab('archived')}
                      className={`text-[11px] font-bold px-3 py-1 rounded-lg transition-all cursor-pointer ${
                        eventTab === 'archived' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      Archived
                    </button>
                  </div>
                </div>

                {displayEvents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-2xl">
                    {eventTab === 'archived' ? 'No archived events.' : `No active events scheduled for ${selectedRso.name} yet.`}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {displayEvents.map((evt) => (
                      <div key={evt.id} className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs hover:border-blue-200 transition">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* Clickable Event Summary Header: Opens Participants */}
                          <div
                            onClick={() => handleOpenRoster(evt)}
                            className="cursor-pointer group flex-1"
                            title="Click to view event participants"
                          >
                            <div className="flex items-center gap-2">
                              <p className="text-xs font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                                {evt.name || evt.title}
                              </p>
                              {evt.is_verified ? (
                                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-full flex items-center gap-1">
                                  <ShieldCheck className="w-3 h-3 text-emerald-600" /> Digitally Sealed
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                                  Unsealed
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-500">
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-blue-600" /> {formatDate(evt.event_date)}
                              </span>
                              {(evt.event_time || evt.end_time) && (
                                <span className="flex items-center gap-1 font-semibold text-slate-700">
                                  <Clock className="w-3.5 h-3.5 text-blue-600" />
                                  <span>{formatEventTimeRange(evt.event_time, evt.end_time)}</span>
                                </span>
                              )}
                              {evt.location && (
                                <span className="flex items-center gap-1">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400" /> {evt.location}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Streamlined Action Bar */}
                          <div className="flex items-center gap-2 flex-wrap shrink-0">
                            {/* Clickable Participants Count Badge */}
                            <button
                              type="button"
                              onClick={() => handleOpenRoster(evt)}
                              className="text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                              title="Click to view event participants list"
                            >
                              <Users className="w-3.5 h-3.5 text-emerald-600" />
                              <span>{evt.attendance_count || 0} / {evt.expected_count !== undefined ? evt.expected_count : '?'} Participants</span>
                            </button>

                            {/* Export Turnout Excel */}
                            <button
                              type="button"
                              onClick={() => handleExportTurnoutExcel(evt)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                              title="Download Excel Turnout Report"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-600" /> Export Excel
                            </button>

                            {/* Archive / Restore Action */}
                            {canManageHierarchy && (
                              <button
                                type="button"
                                onClick={() => handleToggleArchiveEvent(evt)}
                                disabled={archivingEventId === evt.id}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1 transition cursor-pointer"
                                title={evt.is_archived ? "Restore to Active Events" : "Move to Archived"}
                              >
                                {archivingEventId === evt.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Archive className="w-3.5 h-3.5 text-slate-500" />
                                )}
                                <span>{evt.is_archived ? 'Restore' : 'Archive'}</span>
                              </button>
                            )}

                            {/* Adviser Digital Seal Button (Active events only) */}
                            {!evt.is_archived && (isTeacher || isAdmin) && !evt.is_verified && (
                              <button
                                type="button"
                                onClick={() => handleSignSealEvent(evt)}
                                disabled={sealingEventId === evt.id}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 transition shadow-2xs disabled:opacity-50"
                                title="Sign and seal event attendance with Adviser signature"
                              >
                                {sealingEventId === evt.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                )}
                                Digital Seal
                              </button>
                            )}

                            {/* Live NFC Terminal Scan or Closed Badge */}
                            {!evt.is_archived ? (
                              <button
                                type="button"
                                onClick={() => { setScannerModalEvent(evt); setTapFeedback(null); setTapLogs([]); }}
                                className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition shadow-xs"
                              >
                                <Radio className="w-3.5 h-3.5 animate-pulse" /> Tap / Scan NFC
                              </button>
                            ) : (
                              <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-400 text-xs font-semibold border border-slate-200 flex items-center gap-1">
                                Archived · Closed
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}


          </div>
        ) : (
          <div className="lg:col-span-3 flex items-center justify-center min-h-[350px]">
            <p className="text-xs text-slate-400">Select an organization to manage</p>
          </div>
        )}
      </div>


      {/* ── INLINE LIVE NFC EVENT SCANNER MODAL ── */}
      {scannerModalEvent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setScannerModalEvent(null)}>
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-100" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                  Live Event Scanner
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">{scannerModalEvent.name || scannerModalEvent.title}</h3>
                <p className="text-xs text-slate-400">{formatDate(scannerModalEvent.event_date)} · {formatEventTimeRange(scannerModalEvent.event_time, scannerModalEvent.end_time)}</p>
              </div>
              <button onClick={() => setScannerModalEvent(null)} className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Live Visual Scanner Wave */}
            <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-100 text-center space-y-2">
              <div className="w-12 h-12 rounded-full bg-blue-600 text-white mx-auto flex items-center justify-center shadow-md animate-pulse">
                <Radio className="w-6 h-6" />
              </div>
              <p className="text-xs font-bold text-slate-800">Ready to Scan NFC Card</p>
              <p className="text-[11px] text-slate-500">Hold student or faculty card against the device (or use USB scanner)</p>
            </div>

            {/* Live Ticking Cooldown Countdown */}
            {cooldownRemaining !== null && cooldownRemaining > 0 && (
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-between text-xs text-amber-900 animate-pulse">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-600 animate-spin" />
                  <span className="font-semibold">Tap-Out Cooldown Active:</span>
                </div>
                <span className="font-mono font-bold px-2 py-0.5 rounded-lg bg-amber-200 text-amber-900">
                  {Math.floor(cooldownRemaining / 60)}m {cooldownRemaining % 60}s remaining
                </span>
              </div>
            )}
            {cooldownRemaining === 0 && (
              <div className="p-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Cooldown finished! Ready for Time Out tap.</span>
              </div>
            )}

            {/* Tap Feedback Display */}
            {tapFeedback && (
              <div className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-3 animate-in fade-in zoom-in-95 duration-200 ${
                tapFeedback.type === 'success'
                  ? tapFeedback.mode === 'TIME_OUT'
                    ? 'bg-blue-50 text-blue-800 border-blue-200'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}>
                {tapFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{tapFeedback.message}</p>
                  {tapFeedback.user && (
                    <p className="text-[11px] opacity-80 mt-0.5">{tapFeedback.user.full_name} · {tapFeedback.user.student_id || tapFeedback.user.role}</p>
                  )}
                </div>
              </div>
            )}

            {/* Manual Card UID / USB Reader Form */}
            <form onSubmit={handleEventTap} className="flex gap-2">
              <input
                autoFocus
                type="text"
                placeholder="Scan or enter card UID (e.g. 65499D00)..."
                value={cardUidInput}
                onChange={e => setCardUidInput(e.target.value.toUpperCase())}
                className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono uppercase font-bold outline-none focus:border-blue-500"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shrink-0">
                Check In
              </button>
            </form>

            {/* Turnout Roster */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Recent Event Attendees ({tapLogs.length})</span>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  Total Turnout: {scannerModalEvent.attendance_count || tapLogs.length}
                </span>
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1.5">
                {tapLogs.length === 0 ? (
                  <p className="text-xs text-slate-400 italic text-center py-2">No card taps recorded yet this session.</p>
                ) : (
                  tapLogs.slice(0, 8).map((log, i) => (
                    <div key={i} className="p-2 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-slate-800">{log.name || 'Student'}</span>
                        <span className="text-[10px] text-slate-400 font-mono ml-2">{log.uid}</span>
                      </div>
                      <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                        log.mode === 'TIME_OUT' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
                      }`}>
                        {log.mode || 'TIME IN'} · {log.time}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CREATE RSO MODAL (Passcode field removed) */}
      {showCreateRsoModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowCreateRsoModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Create New RSO</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Organization Name *</label>
                <input
                  type="text"
                  placeholder="e.g. UA Junior Philippine Computer Society"
                  value={rsoForm.name}
                  onChange={e => setRsoForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Abbreviation *</label>
                <input
                  type="text"
                  placeholder="e.g. JPCS"
                  value={rsoForm.abbreviation}
                  onChange={e => setRsoForm(f => ({ ...f, abbreviation: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500 uppercase font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">College Department</label>
                <select
                  value={rsoForm.department}
                  onChange={e => setRsoForm(f => ({ ...f, department: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500 bg-white"
                >
                  <option value="College of Information Technology">College of Information Technology</option>
                  <option value="College of Business Administration">College of Business Administration</option>
                  <option value="College of Engineering and Architecture">College of Engineering and Architecture</option>
                  <option value="College of Education">College of Education</option>
                  <option value="College of Nursing and Allied Medical Sciences">College of Nursing and Allied Medical Sciences</option>
                  <option value="College of Arts and Sciences">College of Arts and Sciences</option>
                  <option value="All Departments">All Departments (University-Wide)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Description</label>
                <textarea
                  rows={2}
                  placeholder="Brief mission statement"
                  value={rsoForm.description}
                  onChange={e => setRsoForm(f => ({ ...f, description: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500 resize-none"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button onClick={() => setShowCreateRsoModal(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">Cancel</button>
              <button
                onClick={handleCreateRso}
                disabled={submittingRso || !rsoForm.name || !rsoForm.abbreviation}
                className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {submittingRso ? 'Creating...' : 'Create RSO'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ASSIGN ADVISER MODAL (Populated from GET /api/rso/faculty-list) */}
      {showAssignAdvisorModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowAssignAdvisorModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Assign Faculty Adviser</h3>
            {loadingFaculty ? (
              <div className="flex items-center justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-blue-600" /></div>
            ) : (
              <select
                value={selectedFacultyId}
                onChange={e => setSelectedFacultyId(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-500"
              >
                <option value="">Select faculty member...</option>
                {facultyList.map(f => (
                  <option key={f.user_id || f.id} value={f.user_id || f.id}>
                    {f.full_name || f.name} — {f.department || 'College of Information Technology'}{f.employee_id ? ` (${f.employee_id})` : ''}
                  </option>
                ))}
              </select>
            )}
            <div className="flex gap-2">
              <button onClick={() => setShowAssignAdvisorModal(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">Cancel</button>
              <button
                onClick={handleAssignAdvisor}
                disabled={assigningAdvisor || !selectedFacultyId}
                className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {assigningAdvisor ? 'Assigning...' : 'Assign Adviser'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE EVENT MODAL */}
      {showCreateEventModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowCreateEventModal(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">Create Campus Event</h3>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Event Name *</label>
                <input
                  type="text"
                  placeholder="e.g. UA Dev Summit 2026"
                  value={eventForm.name}
                  onChange={e => setEventForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Date *</label>
                  <input
                    type="date"
                    value={eventForm.event_date}
                    onChange={e => setEventForm(f => ({ ...f, event_date: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Time In</label>
                  <input
                    type="time"
                    value={eventForm.event_time}
                    onChange={e => setEventForm(f => ({ ...f, event_time: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Time Out</label>
                  <input
                    type="time"
                    value={eventForm.end_time || '17:00'}
                    onChange={e => setEventForm(f => ({ ...f, end_time: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs outline-none focus:border-blue-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Target Department</label>
                  <select
                    value={eventForm.target_department}
                    onChange={e => setEventForm(f => ({ ...f, target_department: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="All Departments">All Departments (University-Wide)</option>
                    <option value="College of Information Technology">College of Information Technology</option>
                    <option value="College of Business Administration">College of Business Administration</option>
                    <option value="College of Engineering and Architecture">College of Engineering and Architecture</option>
                    <option value="College of Education">College of Education</option>
                    <option value="College of Nursing and Allied Medical Sciences">College of Nursing and Allied Medical Sciences</option>
                    <option value="College of Arts and Sciences">College of Arts and Sciences</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 block mb-1">Target Year Level</label>
                  <select
                    value={eventForm.target_year_level}
                    onChange={e => setEventForm(f => ({ ...f, target_year_level: e.target.value }))}
                    className="w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs outline-none focus:border-blue-500 bg-white"
                  >
                    <option value="All Year Levels">All Year Levels</option>
                    <option value="1st Year">1st Year</option>
                    <option value="2nd Year">2nd Year</option>
                    <option value="3rd Year">3rd Year</option>
                    <option value="4th Year">4th Year</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1">Location</label>
                <input
                  type="text"
                  placeholder="e.g. St. Thomas Hall"
                  value={eventForm.location}
                  onChange={e => setEventForm(f => ({ ...f, location: e.target.value }))}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2 border-t border-slate-100">
              <button onClick={() => setShowCreateEventModal(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">Cancel</button>
              <button onClick={handleCreateEvent} className="flex-1 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700">Create Event</button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE RSO CONFIRM MODAL */}
      {showDeleteRsoConfirm && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setShowDeleteRsoConfirm(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 text-red-600">
              <ShieldAlert className="w-5 h-5" />
              <h3 className="text-base font-bold text-slate-900">Delete Organization</h3>
            </div>
            <p className="text-xs text-slate-600">
              Are you sure you want to delete <strong>{selectedRso?.name}</strong>? All positions, memberships, and events will be permanently removed.
            </p>
            <div className="flex gap-2">
              <button onClick={() => setShowDeleteRsoConfirm(false)} className="flex-1 py-2 rounded-xl border border-slate-200 text-sm text-slate-600 hover:bg-slate-50">Cancel</button>
              <button
                onClick={handleDeleteRso}
                disabled={deletingRso}
                className="flex-1 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
              >
                {deletingRso ? 'Deleting...' : 'Delete RSO'}
              </button>
            </div>
          </div>
        </div>
      )}
    
      {/* UNASSIGN ADVISER CONFIRM MODAL */}
      {showUnassignAdvisorConfirm && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="text-center space-y-1">
              <h3 className="text-base font-bold text-slate-900">Unassign Faculty Adviser</h3>
              <p className="text-xs text-slate-500">
                Are you sure you want to unassign <span className="font-semibold text-slate-800">{selectedRso?.advisor_name || 'the adviser'}</span> from {selectedRso?.name}? The organization hierarchy and event data will be preserved.
              </p>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                onClick={() => setShowUnassignAdvisorConfirm(false)}
                className="flex-1 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleUnassignAdvisor}
                disabled={unassigningAdvisor}
                className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold transition disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                {unassigningAdvisor ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Unassign'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OPTION A: FULL EVENT ROSTER MODAL */}
      {selectedRosterEvent && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5" onClick={() => setSelectedRosterEvent(null)}>
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-gradient-to-r from-blue-50/60 to-indigo-50/40">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-blue-100 text-blue-700 border border-blue-200">
                    Expected Participants
                  </span>
                  <span className="text-xs text-slate-500 font-mono">
                    {selectedRosterEvent.target_department || 'All Departments'} · {selectedRosterEvent.target_year_level || 'All Years'}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 mt-1">{selectedRosterEvent.name}</h3>
              </div>
              <button
                onClick={() => setSelectedRosterEvent(null)}
                className="p-1.5 rounded-full hover:bg-slate-200 text-slate-400 hover:text-slate-700 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Metrics Bar */}
            <div className="px-5 py-3 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between flex-wrap gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-bold text-slate-700">
                  Total Expected: {rosterData.length}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 font-bold text-emerald-700">
                  Completed: {rosterData.filter(r => r.attendance_status === 'COMPLETED').length}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 font-bold text-amber-700">
                  Incomplete: {rosterData.filter(r => r.attendance_status === 'INCOMPLETE').length}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 font-bold text-rose-700">
                  Absent: {rosterData.filter(r => r.attendance_status === 'ABSENT').length}
                </span>
              </div>

              <button
                onClick={() => handleExportTurnoutExcel(selectedRosterEvent)}
                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 transition shadow-2xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Download Excel
              </button>
            </div>

            {/* Filters & Search */}
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
              <input
                type="text"
                placeholder="Search participant name, ID number, program..."
                value={rosterSearch}
                onChange={e => setRosterSearch(e.target.value)}
                className="flex-1 min-w-[200px] border border-slate-200 rounded-xl px-3 py-1.5 text-xs outline-none focus:border-blue-500"
              />

              <div className="flex items-center gap-1">
                {['ALL', 'COMPLETED', 'INCOMPLETE', 'ABSENT'].map(tab => (
                  <button
                    key={tab}
                    onClick={() => setRosterFilter(tab)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition ${
                      rosterFilter === tab
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            {/* Students List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {loadingRoster ? (
                <div className="flex items-center justify-center py-12 text-slate-400 gap-2">
                  <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                  <span className="text-xs">Loading cohort roster...</span>
                </div>
              ) : rosterData.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  No students matched the target scope for this event.
                </div>
              ) : (
                rosterData
                  .filter(st => {
                    if (rosterFilter !== 'ALL' && st.attendance_status !== rosterFilter) return false;
                    if (rosterSearch) {
                      const q = rosterSearch.toLowerCase();
                      return (
                        (st.full_name || '').toLowerCase().includes(q) ||
                        (st.student_number || '').toLowerCase().includes(q) ||
                        (st.program || '').toLowerCase().includes(q)
                      );
                    }
                    return true;
                  })
                  .map((st, i) => (
                    <div
                      key={st.student_uuid || st.student_number || i}
                      className="p-3 rounded-xl border border-slate-100 hover:border-slate-200 bg-white flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <p className="font-bold text-slate-900 truncate">{st.full_name}</p>
                          <span className="font-mono text-[10px] text-slate-400">
                            {st.student_number}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {st.program} · Year {st.year_level || '?'} · Sec: {st.section || 'General'}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {st.tapped_at && (
                          <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">
                            In: {new Date(st.tapped_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            {st.tapped_out ? ` · Out: ${new Date(st.tapped_out).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
                          </span>
                        )}

                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          st.attendance_status === 'COMPLETED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                            : st.attendance_status === 'INCOMPLETE'
                            ? 'bg-amber-50 text-amber-700 border-amber-300'
                            : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}>
                          {st.attendance_status}
                        </span>
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

export default RsoGovernance;
