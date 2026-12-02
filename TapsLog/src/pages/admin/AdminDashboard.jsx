import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  Users,
  CreditCard,
  Activity,
  Clock,
  Search,
  Download,
  Trash2,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  UserCheck,
  X,
  Loader2
} from 'lucide-react';
import adminService from '../../api/adminService';
import reportService from '../../api/reportService';
import { useAppStore } from '../../store/useAppStore';

const ROLES = ['STUDENT', 'TEACHER', 'ADMIN'];

export function AdminDashboard() {
  const addToast = useAppStore((s) => s.addToast);
  const [telemetry, setTelemetry] = useState(null);
  const [users, setUsers] = useState([]);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);
  const [loadingUsers, setLoadingUsers] = useState(true);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRoleFilter, setSelectedRoleFilter] = useState('');
  const [exportingExcel, setExportingExcel] = useState(false);
  const [unbindingUserId, setUnbindingUserId] = useState(null);
  const [roleUpdatingUserId, setRoleUpdatingUserId] = useState(null);

  // In-app modal confirmation for card unbind
  const [cardToUnbind, setCardToUnbind] = useState(null);

  // User details modal state
  const [selectedUserProfile, setSelectedUserProfile] = useState(null);
  const [loadingUserProfile, setLoadingUserProfile] = useState(false);

  const handleOpenUserModal = async (userRow) => {
    setSelectedUserProfile({
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      role: userRow.role,
      courses: [],
    });
    setLoadingUserProfile(true);
    try {
      const res = await adminService.getUserDetails(userRow.id);
      if (res.success && res.profile) {
        setSelectedUserProfile(res.profile);
      }
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to load user details.', type: 'error' });
    } finally {
      setLoadingUserProfile(false);
    }
  };

  useEffect(() => {
    loadTelemetry();
    loadUsers();
  }, []);

  const loadTelemetry = async () => {
    setLoadingTelemetry(true);
    try {
      const res = await adminService.getTelemetry();
      if (res.success && res.telemetry) {
        setTelemetry(res.telemetry);
      }
    } catch (err) {
      console.error('Failed to load telemetry:', err);
      if (addToast) addToast({ message: `Telemetry error: ${err?.response?.data?.message || err.message}`, type: 'error' });
    } finally {
      setLoadingTelemetry(false);
    }
  };

  const loadUsers = async (search = searchQuery, role = selectedRoleFilter) => {
    setLoadingUsers(true);
    try {
      const res = await adminService.getUsers({ search, role });
      if (res.success && res.users) {
        setUsers(res.users);
      } else {
        if (addToast) addToast({ message: 'No users returned from server.', type: 'warning' });
      }
    } catch (err) {
      console.error('Failed to load users:', err);
      if (addToast) addToast({ message: `User load error: ${err?.response?.data?.message || err.message}`, type: 'error' });
    } finally {
      setLoadingUsers(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    loadUsers(searchQuery, selectedRoleFilter);
  };

  const handleRoleFilterSelect = (role) => {
    setSelectedRoleFilter(role);
    loadUsers(searchQuery, role);
  };

  const handleConfirmUnbind = async () => {
    if (!cardToUnbind) return;
    const { userId, userEmail } = cardToUnbind;
    setUnbindingUserId(userId);
    try {
      const res = await adminService.unbindCard(userId);
      if (res.success) {
        if (addToast) addToast({ message: `NFC Card unbound from ${userEmail}.`, type: 'success' });
        setCardToUnbind(null);
        await Promise.all([loadTelemetry(), loadUsers()]);
      }
    } catch (err) {
      if (addToast) addToast({ message: err?.response?.data?.message || 'Failed to unbind NFC card.', type: 'error' });
    } finally {
      setUnbindingUserId(null);
    }
  };

  const handleRoleChange = async (targetUserId, newRole) => {
    setRoleUpdatingUserId(targetUserId);
    try {
      const res = await adminService.updateUserRole(targetUserId, newRole);
      if (res.success) {
        if (addToast) addToast({ message: `Role updated to ${newRole}.`, type: 'success' });
        await Promise.all([loadTelemetry(), loadUsers()]);
      }
    } catch (err) {
      if (addToast) addToast({ message: err?.response?.data?.message || 'Failed to update user role.', type: 'error' });
    } finally {
      setRoleUpdatingUserId(null);
    }
  };

  const handleExportMasterExcel = async () => {
    setExportingExcel(true);
    try {
      await reportService.downloadMasterExcel();
      if (addToast) addToast({ message: 'Master Excel report downloaded!', type: 'success' });
    } catch (err) {
      if (addToast) addToast({ message: 'Failed to export master university report.', type: 'error' });
    } finally {
      setExportingExcel(false);
    }
  };

  const formatUptime = (seconds) => {
    if (!seconds) return '0m';
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hrs}h ${mins}m`;
  };

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto h-full overflow-y-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-100 text-red-700 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Admin Control Portal</h1>
            <p className="text-xs text-slate-500">System telemetry, card security management, and university directory</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => { loadTelemetry(); loadUsers(); }}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition"
            title="Refresh Directory"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <button
            onClick={handleExportMasterExcel}
            disabled={exportingExcel}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50"
          >
            <Download className="w-4 h-4 text-emerald-400" />
            <span>{exportingExcel ? 'Exporting...' : 'Master Excel Export'}</span>
          </button>
        </div>
      </div>

      {/* Telemetry Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Total Accounts</span>
            <Users className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {loadingTelemetry ? '—' : (telemetry?.totalUsers ?? telemetry?.total_users ?? 0)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Faculty, Students & Admins</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Active NFC Cards</span>
            <CreditCard className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {loadingTelemetry ? '—' : (telemetry?.activeNfcCards ?? telemetry?.active_nfc_cards ?? 0)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">1-Card = 1-Account Locked</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Daily NFC Taps</span>
            <Activity className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {loadingTelemetry ? '—' : (telemetry?.dailyTaps ?? telemetry?.daily_taps ?? 0)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Academic + RSO events today</p>
        </div>

        <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">Backend Uptime</span>
            <Clock className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {loadingTelemetry ? '—' : formatUptime(telemetry?.systemUptimeSeconds ?? telemetry?.server_uptime_seconds)}
          </div>
          <p className="text-[11px] text-slate-400 mt-1">Node.js Express Process</p>
        </div>
      </div>

      {/* Directory & Card Security Management */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
        {/* Table Filter & Search Controls */}
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 w-full sm:w-auto overflow-x-auto">
            <button
              onClick={() => handleRoleFilterSelect('')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                selectedRoleFilter === '' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              All Roles
            </button>
            {ROLES.map((r) => (
              <button
                key={r}
                onClick={() => handleRoleFilterSelect(r)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  selectedRoleFilter === r ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search email, name, student ID..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 outline-none transition"
            />
          </form>
        </div>

        {/* Directory Table */}
        <div className="overflow-x-auto">
          {loadingUsers ? (
            <div className="p-12 text-center text-xs text-slate-400">Loading university user directory...</div>
          ) : users.length === 0 ? (
            <div className="p-12 text-center text-xs text-slate-400">No users found matching your criteria.</div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-3 px-4">User</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">NFC Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr
                    key={u.id}
                    onClick={() => handleOpenUserModal(u)}
                    className="hover:bg-blue-50/40 cursor-pointer transition"
                  >
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900">{u.name || 'Unnamed'}</p>
                      <p className="text-[11px] text-slate-400 font-mono">{u.email}</p>
                    </td>

                    <td className="py-3 px-4" onClick={(e) => e.stopPropagation()}>
                      <select
                        value={u.role}
                        disabled={roleUpdatingUserId === u.id}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        className={`text-[11px] font-bold px-2 py-1 rounded-lg border outline-none cursor-pointer ${
                          u.role === 'ADMIN'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : u.role === 'TEACHER'
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-3 px-4">
                      {u.nfcCard ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Card Bound
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">No Card Bound</span>
                      )}
                    </td>

                    <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                      {u.nfcCard ? (
                        <button
                          onClick={() => setCardToUnbind({ userId: u.id, userEmail: u.email })}
                          disabled={unbindingUserId === u.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-[11px] border border-red-200 transition-all disabled:opacity-50"
                          title="1-Click Card Unbind"
                        >
                          <Trash2 className="w-3 h-3 text-red-600" />
                          <span>{unbindingUserId === u.id ? 'Unbinding...' : 'Unbind NFC'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* IN-APP CONFIRMATION MODAL FOR NFC UNBIND */}
      {cardToUnbind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-100 space-y-4">
            <div className="flex items-center gap-2.5 text-red-600">
              <div className="w-9 h-9 rounded-xl bg-red-50 flex items-center justify-center">
                <ShieldAlert className="w-5 h-5 text-red-600" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Unbind NFC Card</h3>
                <p className="text-[10px] text-slate-400 font-medium">Hardware Identity Detachment</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Are you sure you want to unbind the NFC card from <strong>{cardToUnbind.userEmail}</strong>? The card will be permanently detached and deactivated for this user.
            </p>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCardToUnbind(null)}
                className="btn-ghost text-xs px-3.5 py-2"
                disabled={unbindingUserId === cardToUnbind.userId}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUnbind}
                disabled={unbindingUserId === cardToUnbind.userId}
                className="btn-danger text-xs px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold flex items-center gap-1.5"
              >
                {unbindingUserId === cardToUnbind.userId ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                Confirm Unbind
              </button>
            </div>
          </div>
        </div>
      )}
      {/* USER DETAILS MODAL (Click any user row) */}
      {selectedUserProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-fade-in"
          onClick={() => setSelectedUserProfile(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-3xl p-5 shadow-2xl border border-slate-100 space-y-4 max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 font-bold text-sm ${
                  selectedUserProfile.role === 'TEACHER'
                    ? 'bg-indigo-100 text-indigo-700'
                    : selectedUserProfile.role === 'ADMIN'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-emerald-100 text-emerald-700'
                }`}>
                  {(selectedUserProfile.name || 'U')[0].toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">{selectedUserProfile.name}</h3>
                  <p className="text-[11px] text-slate-400 font-mono truncate">{selectedUserProfile.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserProfile(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingUserProfile ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                <span>Loading profile &amp; courses...</span>
              </div>
            ) : (
              <div className="space-y-4 overflow-y-auto pr-1">
                {/* Identity Metadata */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Role</p>
                    <p className="text-xs font-bold text-slate-800 mt-0.5">{selectedUserProfile.role}</p>
                  </div>

                  {selectedUserProfile.role === 'STUDENT' && (
                    <>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Student ID</p>
                        <p className="text-xs font-bold font-mono text-slate-800 mt-0.5">
                          {selectedUserProfile.student_id || '—'}
                        </p>
                      </div>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 col-span-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Program &amp; Year Level</p>
                        <p className="text-xs font-semibold text-slate-800 mt-0.5">
                          {selectedUserProfile.program || 'N/A'}{selectedUserProfile.year_level ? ` • Year ${selectedUserProfile.year_level}` : ''}
                        </p>
                      </div>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 col-span-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Section(s)</p>
                        <p className="text-xs font-semibold text-slate-800 mt-0.5">
                          {selectedUserProfile.courses?.length > 0
                            ? [...new Set(selectedUserProfile.courses.map((c) => c.section).filter(Boolean))].join(', ') || 'General'
                            : 'No section assigned'}
                        </p>
                      </div>
                    </>
                  )}

                  {selectedUserProfile.role === 'TEACHER' && (
                    <>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Teacher ID</p>
                        <p className="text-xs font-bold font-mono text-slate-800 mt-0.5">
                          {selectedUserProfile.employee_id || '—'}
                        </p>
                      </div>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 col-span-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Department</p>
                        <p className="text-xs font-semibold text-slate-800 mt-0.5">
                          {selectedUserProfile.department || 'Faculty'}
                        </p>
                      </div>
                    </>
                  )}
                </div>

                {/* Enrolled / Teaching Courses */}
                {selectedUserProfile.role !== 'ADMIN' && (
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {selectedUserProfile.role === 'TEACHER' ? 'Courses Teaching' : 'Courses Enrolled'} ({selectedUserProfile.courses?.length || 0})
                    </p>
                    {selectedUserProfile.courses && selectedUserProfile.courses.length > 0 ? (
                      <div className="space-y-2">
                        {selectedUserProfile.courses.map((course) => (
                          <div
                            key={course.id}
                            className="p-3 rounded-2xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-100 font-mono">
                                  {course.course_code}
                                </span>
                                <span className="text-[11px] font-semibold text-slate-500">
                                  {course.section || 'General'}
                                </span>
                              </div>
                              <p className="text-xs font-semibold text-slate-800 mt-1 truncate">
                                {course.course_name}
                              </p>
                              {(course.day_of_week || course.time_in) && (
                                <p className="text-[11px] text-slate-400 mt-0.5">
                                  {course.day_of_week || ''} {course.time_in && course.time_out ? `• ${course.time_in} – ${course.time_out}` : ''}
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-200 text-center text-xs text-slate-400">
                        {selectedUserProfile.role === 'TEACHER'
                          ? 'No active courses assigned yet.'
                          : 'Not enrolled in any active courses yet.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedUserProfile(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDashboard;
