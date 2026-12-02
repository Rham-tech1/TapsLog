import api from './axiosInstance';

/**
 * Admin Service: Manages university telemetry, user accounts, NFC card bindings, and roles.
 */
const adminService = {
  /**
   * Fetch real-time system metrics (total users, active cards, daily taps, uptime)
   */
  getTelemetry: async () => {
    const response = await api.get('/admin/telemetry');
    return response.data;
  },

  /**
   * Fetch users list with optional search query and role filter
   * Supports both object ({ search, role }) or positional params (query, role)
   */
  getUsers: async (queryOrObj = '', roleArg = '') => {
    const params = {};
    if (typeof queryOrObj === 'object' && queryOrObj !== null) {
      const q = queryOrObj.search || queryOrObj.query || queryOrObj.q;
      if (q) params.query = q;
      const r = queryOrObj.role;
      if (r && r !== 'ALL') params.role = r;
    } else {
      if (queryOrObj) params.query = queryOrObj;
      if (roleArg && roleArg !== 'ALL') params.role = roleArg;
    }

    const response = await api.get('/admin/users', { params });
    return response.data;
  },

  /**
   * Unbind an active NFC card from a user account (1-Click Action)
   * @param {string} userId - UUID of user whose card is to be released
   */
  unbindCard: async (userId) => {
    const response = await api.delete(`/admin/unbind-card/${userId}`);
    return response.data;
  },

  /**
   * Fetch detailed profile + enrolled/teaching courses for a specific user
   * @param {string} userId - UUID of target user
   */
  getUserDetails: async (userId) => {
    const response = await api.get(`/admin/users/${userId}/details`);
    return response.data;
  },

  /**
   * Elevate or change a user's role (STUDENT, TEACHER, ADMIN)
   * @param {string} targetUserId - UUID of target user
   * @param {string} newRole - 'STUDENT' | 'TEACHER' | 'ADMIN'
   */
  updateUserRole: async (targetUserId, newRole) => {
    const response = await api.patch('/admin/user-role', {
      target_user_id: targetUserId,
      new_role: newRole
    });
    return response.data;
  }
};

export default adminService;
