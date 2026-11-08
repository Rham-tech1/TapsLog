import api from './axiosInstance';

/**
 * Course Service: Google Classroom style course management, schedules, join codes, and rosters.
 */
const courseService = {
  /**
   * Create a new course with optional timetable schedules
   */
  createCourse: async (courseData) => {
    const response = await api.post('/courses/create', courseData);
    return response.data;
  },

  /**
   * Dispatch a GSuite invitation to a student via their @ua.edu.ph email
   */
  inviteStudent: async (courseId, studentEmail, teacherId) => {
    const response = await api.post('/courses/invite', {
      course_id: courseId,
      student_email: studentEmail,
      teacher_id: teacherId
    });
    return response.data;
  },

  /**
   * Retrieve all pending course invitations for a student
   */
  getStudentInvitations: async (studentId) => {
    const response = await api.get(`/courses/invitations/student/${studentId}`);
    return response.data;
  },

  /**
   * Respond to a course invitation (ACCEPT or DECLINE)
   */
  respondToInvitation: async (invitationId, action) => {
    const response = await api.post('/courses/invitations/respond', {
      invitation_id: invitationId,
      action: action
    });
    return response.data;
  },

  /**
   * Enroll a student into a course using a Join Code (e.g., TAPS-AB3X9K)
   */
  joinCourse: async (joinCode, studentId) => {
    const response = await api.post('/courses/join', {
      join_code: joinCode,
      student_id: studentId
    });
    return response.data;
  },

  /**
   * Retrieve all courses taught by a teacher
   */
  getTeacherCourses: async (teacherId) => {
    const response = await api.get(`/courses/teacher/${teacherId}`);
    return response.data;
  },

  /**
   * Retrieve all courses a student is actively enrolled in
   */
  getStudentCourses: async (studentId) => {
    const response = await api.get(`/courses/student/${studentId}`);
    return response.data;
  },

  /**
   * Fetch complete enrolled student roster for a course
   */
  getCourseRoster: async (courseId) => {
    const response = await api.get(`/courses/${courseId}/roster`);
    return response.data;
  },

  /**
   * Regenerate unique 6-character Join Code
   */
  regenerateJoinCode: async (courseId) => {
    const response = await api.patch(`/courses/${courseId}/regenerate-code`);
    return response.data;
  },

  /**
   * Toggle join locking for course
   */
  toggleJoinLock: async (courseId) => {
    const response = await api.patch(`/courses/${courseId}/toggle-lock`);
    return response.data;
  },

  /**
   * Archive / Unarchive course
   */
  toggleArchiveCourse: async (courseId) => {
    const response = await api.patch(`/courses/${courseId}/archive`);
    return response.data;
  },

  /**
   * Remove / Unenroll student from course roster
   */
  deleteRosterStudent: async (courseId, studentId) => {
    const response = await api.delete(`/courses/${courseId}/roster/${studentId}`);
    return response.data;
  }
};

export default courseService;
