/**
 * mockData.js — Master Data & Fallback Constants for TapsLog
 * Cleaned and purged of fake static student and ticker registries.
 * Real attendance, rosters, and schedules are loaded dynamically from Supabase backend.
 */

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const AUTHORIZED_FACULTY = [];
export const MADALIPAY_TEACHER = null;
export const MOCK_TEACHER = null;
export const MOCK_STUDENT_SECTIONS = [];
export const ENROLLED_STUDENTS = [];
export const MOCK_STUDENT = null;

export const MOCK_SCHEDULES = [];

export const MOCK_SCHEDULE_RESPONSE = {
  current_class: null,
  next_class: null,
  all_schedules: [],
};

export function getScheduleForTeacher(teacherQuery) {
  return {
    current_class: null,
    next_class: null,
    all_schedules: [],
  };
}

export function makeMockScanEvent(index = 0) {
  return null;
}

export function generateInitialFeed() {
  return [];
}
