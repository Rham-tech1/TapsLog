const express = require('express');
const router = express.Router();
const ExcelJS = require('exceljs');
const db = require('../config/db');

const PH_TZ = 'Asia/Manila';

const formatManilaDate = (val) => {
  if (!val) return 'N/A';
  return new Date(val).toLocaleDateString('en-US', { timeZone: PH_TZ });
};

const formatManilaTime = (val) => {
  if (!val) return '—';
  return new Date(val).toLocaleTimeString('en-US', {
    timeZone: PH_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatManilaDateTime = (val = new Date()) =>
  new Date(val).toLocaleString('en-US', { timeZone: PH_TZ });

/**
 * GET /api/reports/course/:course_id/excel
 * Exports course attendance roster as .xlsx spreadsheet.
 * Optional query param ?session_id=<uuid> exports only that specific session.
 */
router.get('/course/:course_id/excel', async (req, res) => {
  const { course_id } = req.params;
  const session_id = req.query.session_id ? String(req.query.session_id).trim() : null;

  try {
    // 1. Fetch course details
    const courseRes = await db.query(
      `SELECT c.*, t.full_name AS teacher_name 
       FROM courses c
       LEFT JOIN course_teachers ct ON c.id = ct.course_id AND ct.role = 'PRIMARY'
       LEFT JOIN teachers t ON ct.teacher_id = t.id
       WHERE c.id = $1`,
      [course_id]
    );

    if (courseRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Course not found.' });
    }

    const course = courseRes.rows[0];

    // 2. Fetch attendance logs (filtered by session_id if provided)
    const queryParams = [course_id];
    let sessionFilterSql = '';
    if (session_id) {
      queryParams.push(session_id);
      sessionFilterSql = ` AND sess.id = $${queryParams.length}`;
    }

    const logsRes = await db.query(
      `SELECT al.tapped_in, al.tapped_out, al.scanned_at, al.status,
              s.student_id AS student_number, s.full_name, s.program, s.year_level,
              u.email, sess.started_at AS session_date
       FROM attendance_logs al
       JOIN attendance_sessions sess ON al.session_id = sess.id
       JOIN students s ON al.student_id = s.id
       JOIN users u ON s.user_id = u.id
       WHERE sess.course_id = $1${sessionFilterSql}
       ORDER BY al.scanned_at DESC`,
      queryParams
    );

    // 3. Construct Excel Workbook
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'TapsLog Smart Attendance';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Course Attendance');

    // Title & Metadata Block
    sheet.mergeCells('A1:I1');
    sheet.getCell('A1').value = 'UNIVERSITY OF ASSUMPTION — TAPSLOG SMART ATTENDANCE';
    sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
    sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 28;

    sheet.mergeCells('A2:I2');
    sheet.getCell('A2').value = `Course: [${course.course_code}] ${course.course_name} | Section: ${course.section || 'General'} | Instructor: ${course.teacher_name || 'Assigned Faculty'}`;
    sheet.getCell('A2').font = { bold: true, size: 11, color: { argb: 'FF1E293B' } };
    sheet.getCell('A2').alignment = { horizontal: 'left', vertical: 'middle' };
    sheet.getRow(2).height = 20;

    sheet.mergeCells('A3:I3');
    const scopeLabel = session_id ? 'Single Session Export' : 'All Sessions';
    sheet.getCell('A3').value = `Generated: ${formatManilaDateTime()} PST | Scope: ${scopeLabel} | Total Records: ${logsRes.rowCount}`;
    sheet.getCell('A3').font = { italic: true, size: 10, color: { argb: 'FF64748B' } };
    sheet.getRow(3).height = 18;

    // Header Row on line 5
    const headerRowNumber = 5;
    const headerRow = sheet.getRow(headerRowNumber);
    headerRow.values = [
      'Student ID',
      'Full Name',
      'Program',
      'Year Level',
      'Institutional Email',
      'Session Date',
      'Tapped In',
      'Tapped Out',
      'Status'
    ];
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF2563EB' }
    };
    headerRow.height = 22;

    sheet.columns = [
      { key: 'student_number', width: 16 },
      { key: 'full_name', width: 28 },
      { key: 'program', width: 18 },
      { key: 'year_level', width: 12 },
      { key: 'email', width: 30 },
      { key: 'session_date', width: 16 },
      { key: 'tapped_in', width: 16 },
      { key: 'tapped_out', width: 16 },
      { key: 'status', width: 14 }
    ];

    logsRes.rows.forEach(row => {
      const timeIn = row.tapped_in || row.scanned_at;
      const r = sheet.addRow({
        student_number: row.student_number,
        full_name: row.full_name,
        program: row.program || 'N/A',
        year_level: row.year_level || 'N/A',
        email: row.email,
        session_date: formatManilaDate(row.session_date),
        tapped_in: formatManilaTime(timeIn),
        tapped_out: formatManilaTime(row.tapped_out),
        status: row.status
      });

      // Status color highlighting
      const statusCell = r.getCell(9);
      if (row.status === 'PRESENT' || row.status === 'COMPLETED') {
        statusCell.font = { bold: true, color: { argb: 'FF166534' } };
      } else if (row.status === 'LATE') {
        statusCell.font = { bold: true, color: { argb: 'FFB45309' } };
      } else if (row.status === 'ABSENT') {
        statusCell.font = { bold: true, color: { argb: 'FFDC2626' } };
      }
    });

    const filename = `TapsLog_Attendance_${course.course_code}_${Date.now()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('[Course Excel Export Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to generate course Excel report.' });
  }
});

/**
 * GET /api/reports/rso-event/:event_id/excel
 * Exports RSO event attendance log as .xlsx with Section, Year Level, and Adviser Seal Status.
 */
router.get('/rso-event/:event_id/excel', async (req, res) => {
  const { event_id } = req.params;

  try {
    const eventRes = await db.query(
      `SELECT e.*, r.name AS rso_name, r.abbreviation 
       FROM rso_events e
       JOIN rso_entities r ON e.rso_id = r.id
       WHERE e.id = $1`,
      [event_id]
    );

    if (eventRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'RSO event not found.' });
    }

    const event = eventRes.rows[0];

    // Option A: Full Cohort Roster Query (Target Department + Year Level)
    const logsRes = await db.query(
      `SELECT s.student_id AS student_number,
              s.full_name,
              s.program,
              s.year_level,
              COALESCE((SELECT c.section FROM course_enrollments ce JOIN courses c ON ce.course_id = c.id WHERE ce.student_id = s.id LIMIT 1), 'General') AS section,
              u.email,
              ea.tapped_at,
              ea.tapped_out,
              CASE
                WHEN ea.tapped_at IS NOT NULL AND ea.tapped_out IS NOT NULL THEN 'COMPLETED'
                WHEN ea.tapped_at IS NOT NULL AND ea.tapped_out IS NULL THEN 'INCOMPLETE ATTENDANCE'
                ELSE 'ABSENT'
              END AS status
       FROM students s
       JOIN users u ON s.user_id = u.id
       LEFT JOIN rso_event_attendance ea ON (ea.event_id = $1 AND ea.user_id = u.id)
       WHERE (
         $2 = 'All Departments' OR
         s.program ILIKE '%' || $2 || '%' OR
         ($2 = 'College of Information Technology' AND (s.program ILIKE '%Information Technology%' OR s.program ILIKE '%Computer%')) OR
         ($2 = 'College of Business Administration' AND (s.program ILIKE '%Business%' OR s.program ILIKE '%Accountancy%')) OR
         ($2 = 'College of Engineering and Architecture' AND (s.program ILIKE '%Engineering%' OR s.program ILIKE '%Architecture%')) OR
         ($2 = 'College of Education' AND s.program ILIKE '%Education%') OR
         ($2 = 'College of Nursing and Allied Medical Sciences' AND s.program ILIKE '%Nursing%') OR
         ($2 = 'College of Arts and Sciences' AND (s.program ILIKE '%Psychology%' OR s.program ILIKE '%Arts%'))
       )
       AND (
         $3 = 'All Year Levels' OR
         s.year_level = CAST(NULLIF(REGEXP_REPLACE($3, '[^0-9]', '', 'g'), '') AS integer)
       )
       ORDER BY
         CASE
           WHEN ea.tapped_at IS NOT NULL AND ea.tapped_out IS NOT NULL THEN 1
           WHEN ea.tapped_at IS NOT NULL THEN 2
           ELSE 3
         END ASC,
         s.full_name ASC`,
      [event_id, event.target_department || 'All Departments', event.target_year_level || 'All Year Levels']
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Event Tap Turnout');

    // Title & Metadata
    sheet.mergeCells('A1:H1');
    const rsoTitle = (event.rso_name || 'RSO').toUpperCase();
    sheet.getCell('A1').value = `UA RSO EVENT TURNOUT — ${rsoTitle}`;
    sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
    sheet.getCell('A1').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    sheet.getCell('A1').alignment = { horizontal: 'center', vertical: 'middle' };
    sheet.getRow(1).height = 28;

    sheet.mergeCells('A2:H2');
    const sealText = event.is_verified ? `[VERIFIED] Signed by Faculty Adviser on ${new Date(event.adviser_signed_at).toLocaleDateString()}` : '[UNSEALED] Pending Faculty Adviser Signature';
    sheet.getCell('A2').value = `Event: ${event.name || 'Campus Event'} | Status: ${sealText} | Turnout: ${logsRes.rowCount}`;
    sheet.getCell('A2').font = { bold: true, size: 11, color: { argb: 'FF064E3B' } };
    sheet.getRow(2).height = 20;

    const headerRow = sheet.getRow(4);
    headerRow.values = [
      'Student ID',
      'Full Name',
      'Program',
      'Year Level',
      'Section',
      'Institutional Email',
      'Time In',
      'Time Out',
      'Status'
    ];
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF059669' }
    };
    headerRow.height = 22;

    sheet.columns = [
      { key: 'student_number', width: 16 },
      { key: 'full_name', width: 28 },
      { key: 'program', width: 18 },
      { key: 'year_level', width: 12 },
      { key: 'section', width: 14 },
      { key: 'email', width: 30 },
      { key: 'tapped_in', width: 18 },
      { key: 'tapped_out', width: 18 },
      { key: 'status', width: 14 }
    ];

    logsRes.rows.forEach(r => {
      sheet.addRow({
        student_number: r.student_number || 'N/A',
        full_name: r.full_name,
        program: r.program || 'N/A',
        year_level: r.year_level || 'N/A',
        section: r.section || 'General',
        email: r.email,
        tapped_in: r.tapped_at ? formatManilaTime(r.tapped_at) : 'N/A',
        tapped_out: formatManilaTime(r.tapped_out),
        status: r.status || 'ATTENDED'
      });
    });

    const filename = `TapsLog_Event_${event.abbreviation}_${Date.now()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('[RSO Event Excel Export Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to generate RSO event Excel report.' });
  }
});

/**
 * GET /api/reports/master/excel
 * System-wide master attendance audit export
 */
router.get('/master/excel', async (req, res) => {
  try {
    const logsRes = await db.query(
      `SELECT al.scanned_at, al.tapped_in, al.tapped_out, al.status,
              s.student_id AS student_number, s.full_name AS student_name, s.program,
              c.course_code, c.course_name, c.section,
              t.full_name AS instructor_name
       FROM attendance_logs al
       JOIN attendance_sessions sess ON al.session_id = sess.id
       JOIN courses c ON sess.course_id = c.id
       JOIN students s ON al.student_id = s.id
       LEFT JOIN course_teachers ct ON c.id = ct.course_id AND ct.role = 'PRIMARY'
       LEFT JOIN teachers t ON ct.teacher_id = t.id
       ORDER BY al.scanned_at DESC
       LIMIT 1000`
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Master Audit Logs');

    sheet.columns = [
      { header: 'Student ID', key: 'student_number', width: 16 },
      { header: 'Student Name', key: 'student_name', width: 28 },
      { header: 'Program', key: 'program', width: 16 },
      { header: 'Course Code', key: 'course_code', width: 14 },
      { header: 'Course Name', key: 'course_name', width: 24 },
      { header: 'Section', key: 'section', width: 12 },
      { header: 'Instructor', key: 'instructor_name', width: 24 },
      { header: 'Tapped In', key: 'tapped_in', width: 16 },
      { header: 'Tapped Out', key: 'tapped_out', width: 16 },
      { header: 'Status', key: 'status', width: 14 }
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' }
    };

    logsRes.rows.forEach(r => {
      sheet.addRow({
        student_number: r.student_number,
        student_name: r.student_name,
        program: r.program || 'N/A',
        course_code: r.course_code,
        course_name: r.course_name,
        section: r.section || 'General',
        instructor_name: r.instructor_name || 'N/A',
        tapped_in: formatManilaTime(r.tapped_in),
        tapped_out: formatManilaTime(r.tapped_out),
        status: r.status
      });
    });

    const filename = `TapsLog_Master_Export_${Date.now()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error('[Master Excel Export Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to generate master Excel report.' });
  }
});

module.exports = router;
