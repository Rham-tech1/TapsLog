const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../config/db');
const { decryptCardUid } = require('../utils/security');

/**
 * Utility: Compute SHA-256 hash of raw NFC UID
 */
const hashUid = (rawUid) => {
  return crypto.createHash('sha256').update(rawUid.trim().toLowerCase()).digest('hex');
};

/**
 * Dual-method NFC Card Resolver:
 * Normalizes hex UID, checks candidate SHA-256 hashes, decrypts stored AES-256-GCM payloads,
 * and falls back to student school ID lookup if manually entered.
 */
async function resolveCardUser(rawCardInput) {
  if (!rawCardInput) return null;
  const rawStr = String(rawCardInput).trim();
  const cleanHex = rawStr.replace(/[^a-fA-F0-9]/g, '');

  const candidates = new Set();
  if (cleanHex) {
    candidates.add(crypto.createHash('sha256').update(cleanHex.toLowerCase()).digest('hex'));
    candidates.add(crypto.createHash('sha256').update(cleanHex.toUpperCase()).digest('hex'));
  }
  candidates.add(crypto.createHash('sha256').update(rawStr.toLowerCase()).digest('hex'));
  candidates.add(crypto.createHash('sha256').update(rawStr.toUpperCase()).digest('hex'));

  const candidateArray = Array.from(candidates);

  // 1. Direct query across all candidate hashes
  const cardRes = await db.query(
    `SELECT user_id, is_active, card_uid_hash, card_uid_encrypted 
     FROM nfc_cards 
     WHERE card_uid_hash = ANY($1::text[]) AND is_active = TRUE 
     LIMIT 1`,
    [candidateArray]
  );

  if (cardRes.rowCount > 0) {
    return {
      userId: cardRes.rows[0].user_id,
      cardHash: cardRes.rows[0].card_uid_hash,
      matchedBy: 'hash'
    };
  }

  // 2. AES-256-GCM decrypt fallback
  const allCards = await db.query(
    `SELECT user_id, is_active, card_uid_hash, card_uid_encrypted 
     FROM nfc_cards 
     WHERE is_active = TRUE AND card_uid_encrypted IS NOT NULL`
  );

  for (const row of allCards.rows) {
    try {
      const enc = typeof row.card_uid_encrypted === 'string'
        ? JSON.parse(row.card_uid_encrypted)
        : row.card_uid_encrypted;

      if (enc && enc.encryptedData && enc.iv && enc.authTag) {
        const decrypted = decryptCardUid(enc.encryptedData, enc.iv, enc.authTag);
        const cleanDec = decrypted.replace(/[^a-fA-F0-9]/g, '');

        if (
          (cleanHex && cleanDec.toLowerCase() === cleanHex.toLowerCase()) ||
          decrypted.trim().toLowerCase() === rawStr.toLowerCase()
        ) {
          return {
            userId: row.user_id,
            cardHash: row.card_uid_hash,
            matchedBy: 'decrypt'
          };
        }
      }
    } catch (e) {}
  }

  // 3. Fallback: match by student school ID number
  const studentCheck = await db.query(
    `SELECT user_id FROM students WHERE LOWER(student_id) = $1 LIMIT 1`,
    [rawStr.toLowerCase()]
  );
  if (studentCheck.rowCount > 0) {
    return {
      userId: studentCheck.rows[0].user_id,
      cardHash: candidateArray[0],
      matchedBy: 'student_id'
    };
  }

  return null;
}


/**
 * POST /api/attendance/session/start
 * Teacher initiates an active scanning session for a course.
 * Enforces Option A1 (Primary teacher check).
 */
router.post('/session/start', async (req, res) => {
  const course_id = req.body.course_id || req.body.courseId;
  const rawTeacherId = req.body.teacher_id || req.body.teacherId;
  const gracePeriodMins = parseInt(req.body.grace_period_mins || req.body.gracePeriodMins || 15, 10);

  if (!course_id || !rawTeacherId) {
    return res.status(400).json({
      success: false,
      message: 'course_id and teacher_id are required.'
    });
  }

  try {
    // Dual-resolve teacher_id: accept both teachers.id and users.id (user.id from JWT)
    let teacher_id = rawTeacherId;
    const directCheck = await db.query('SELECT id FROM teachers WHERE id = $1', [rawTeacherId]);
    if (directCheck.rowCount === 0) {
      const byUserCheck = await db.query('SELECT id FROM teachers WHERE user_id = $1', [rawTeacherId]);
      if (byUserCheck.rowCount > 0) {
        teacher_id = byUserCheck.rows[0].id;
      }
    }

    // 1. Option A1 Observer Verification: Confirm teacher is assigned and is PRIMARY
    const teacherCheck = await db.query(
      `SELECT ct.role, c.day_of_week
       FROM course_teachers ct
       JOIN courses c ON ct.course_id = c.id
       WHERE ct.course_id = $1 AND ct.teacher_id = $2`,
      [course_id, teacher_id]
    );

    if (teacherCheck.rowCount === 0) {
      return res.status(403).json({
        success: false,
        message: 'Teacher is not assigned to this course.'
      });
    }

    const teacherRole = teacherCheck.rows[0].role;
    if (teacherRole !== 'PRIMARY') {
      return res.status(403).json({
        success: false,
        message: `Action denied. You are assigned as ${teacherRole}. Only PRIMARY teachers can operate scanning sessions.`
      });
    }

    // 2. Day-of-week guard: prevent starting session on wrong day (bypassed for makeup/test sessions)
    const scheduledDay = (teacherCheck.rows[0].day_of_week || '').trim();
    const force_override = req.body.force_override === true;
    if (scheduledDay && !force_override) {
      // Determine today's day of week in Asia/Manila timezone
      const manilaDayName = new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Manila' });
      // Support comma/slash/space separated multiple days: e.g. "Monday, Tuesday" or "Monday, Wednesday, Friday"
      const parsedDays = scheduledDay.split(/[,/ ]+/).map(d => d.trim().toLowerCase()).filter(Boolean);
      
      const dayMatches = parsedDays.some(d => 
        d === manilaDayName.toLowerCase() || 
        manilaDayName.toLowerCase().startsWith(d) || 
        d.startsWith(manilaDayName.toLowerCase().slice(0, 3))
      );

      if (!dayMatches) {
        return res.status(400).json({
          success: false,
          message: `Schedule mismatch: This class is scheduled for ${scheduledDay}, not today (${manilaDayName}).`
        });
      }
    }

    // 2. Close any prior unresolved active session for this course
    await db.query(
      `UPDATE attendance_sessions 
       SET is_active = FALSE, ended_at = NOW() 
       WHERE course_id = $1 AND is_active = TRUE`,
      [course_id]
    );

    // 3. Create new attendance session
    const sessionRes = await db.query(
      `INSERT INTO attendance_sessions (course_id, teacher_id, is_active, started_at)
       VALUES ($1, $2, TRUE, NOW())
       RETURNING id, course_id, teacher_id, is_active, started_at`,
      [course_id, teacher_id]
    );

    return res.status(201).json({
      success: true,
      message: 'Attendance scanning session activated.',
      session: sessionRes.rows[0]
    });
  } catch (error) {
    console.error('[Session Start Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to initiate attendance session.' });
  }
});

/**
 * POST /api/attendance/session/stop
 * Concludes an active session.
 */
router.post('/session/stop', async (req, res) => {
  const session_id = req.body.session_id || req.body.session_db_id;
  const course_id = req.body.course_id;

  if (!session_id && !course_id) {
    return res.status(400).json({ success: false, message: 'session_id or course_id is required.' });
  }

  try {
    let updateRes = null;
    if (session_id) {
      updateRes = await db.query(
        `UPDATE attendance_sessions 
         SET is_active = FALSE, ended_at = NOW() 
         WHERE id = $1 AND is_active = TRUE 
         RETURNING id, course_id, ended_at`,
        [session_id]
      );
    }

    if ((!updateRes || updateRes.rowCount === 0) && (course_id || session_id)) {
      const fallbackCourseId = course_id || session_id;
      updateRes = await db.query(
        `UPDATE attendance_sessions 
         SET is_active = FALSE, ended_at = NOW() 
         WHERE course_id = $1 AND is_active = TRUE 
         RETURNING id, course_id, ended_at`,
        [fallbackCourseId]
      );
    }

    return res.json({
      success: true,
      message: 'Attendance session successfully concluded.',
      session: (updateRes && updateRes.rows[0]) || null
    });
  } catch (error) {
    console.error('[Session Stop Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to stop session.' });
  }
});

/**
 * GET /api/attendance/session/active/:course_id
 * Returns current active session metadata for a course.
 */
router.get('/session/active/:course_id', async (req, res) => {
  const { course_id } = req.params;

  try {
    const sessionRes = await db.query(
      `SELECT s.id, s.course_id, s.teacher_id, s.started_at, s.is_active,
              c.course_name, c.course_code, t.full_name AS teacher_name
       FROM attendance_sessions s
       JOIN courses c ON s.course_id = c.id
       JOIN teachers t ON s.teacher_id = t.id
       WHERE s.course_id = $1 AND s.is_active = TRUE
       LIMIT 1`,
      [course_id]
    );

    if (sessionRes.rowCount === 0) {
      return res.json({ success: true, active: false, session: null });
    }

    return res.json({ success: true, active: true, session: sessionRes.rows[0] });
  } catch (error) {
    console.error('[Get Active Session Error]:', error);
    return res.status(500).json({ success: false, message: 'Error retrieving active session.' });
  }
});

/**
 * GET /api/attendance/active-for-teacher/:teacher_id
 * Returns any currently active session for a teacher across all their courses.
 */
router.get('/active-for-teacher/:teacher_id', async (req, res) => {
  const { teacher_id } = req.params;

  try {
    const sessionRes = await db.query(
      `SELECT s.id, s.course_id, s.teacher_id, s.started_at, s.is_active, s.grace_period_mins,
              c.course_name, c.course_code, c.section, c.time_in, c.time_out
       FROM attendance_sessions s
       JOIN courses c ON s.course_id = c.id
       WHERE (s.teacher_id = $1 OR s.teacher_id IN (SELECT id FROM teachers WHERE user_id = $1))
         AND s.is_active = TRUE
       ORDER BY s.started_at DESC
       LIMIT 1`,
      [teacher_id]
    );

    if (sessionRes.rowCount === 0) {
      return res.json({ success: true, active: false, session: null });
    }

    const row = sessionRes.rows[0];
    return res.json({
      success: true,
      active: true,
      session: {
        id: row.course_id,
        course_id: row.course_id,
        session_id: row.id,
        session_db_id: row.id,
        subject: row.course_name,
        course_code: row.course_code,
        section: row.section || 'Default Section',
        room: row.room || 'Room TBA',
        grace_period_mins: row.grace_period_mins || 15,
        started_at: row.started_at,
        status: 'ACTIVE'
      }
    });
  } catch (error) {
    console.error('[Get Teacher Active Session Error]:', error);
    return res.status(500).json({ success: false, message: 'Error retrieving active session.' });
  }
});

/**
 * POST /api/attendance/scan
 * Core NFC tap ingestion endpoint.
 * Validates card UID hash, verifies student enrollment, and logs presence.
 */
router.post('/scan', async (req, res) => {
  const card_uid = req.body.card_uid || req.body.cardUid;
  const session_id = req.body.session_id || req.body.sessionId;

  if (!card_uid || !session_id) {
    return res.status(400).json({
      success: false,
      message: 'card_uid and session_id are required.'
    });
  }

  try {
    // 1. Verify session exists and is currently active
    const sessionRes = await db.query(
      `SELECT id, course_id, is_active, started_at, COALESCE(grace_period_mins, 15) AS grace_period_mins FROM attendance_sessions WHERE id = $1`,
      [session_id]
    );

    if (sessionRes.rowCount === 0 || !sessionRes.rows[0].is_active) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or inactive attendance session.'
      });
    }

    const courseId = sessionRes.rows[0].course_id;

    // 2 & 3. Multi-format card UID resolution (clean hex, candidate hashes, AES decrypt, student_id fallback)
    const cardResolved = await resolveCardUser(card_uid);

    if (!cardResolved) {
      return res.status(404).json({
        success: false,
        message: 'Unrecognized or inactive NFC card.'
      });
    }

    const userId = cardResolved.userId;
    const cardHash = cardResolved.cardHash;

    // 4. Resolve student profile
    const studentRes = await db.query(
      `SELECT id, full_name, student_id, program, year_level 
       FROM students 
       WHERE user_id = $1`,
      [userId]
    );

    if (studentRes.rowCount === 0) {
      return res.status(404).json({
        success: false,
        message: 'NFC card is not registered to an active student account.'
      });
    }

    const student = studentRes.rows[0];

    // 5. Verify student is enrolled in the course
    const enrollmentRes = await db.query(
      `SELECT id, status FROM course_enrollments 
       WHERE course_id = $1 AND student_id = $2`,
      [courseId, student.id]
    );

    if (enrollmentRes.rowCount === 0 || enrollmentRes.rows[0].status !== 'ACTIVE') {
      return res.status(403).json({
        success: false,
        message: `Student ${student.full_name} is not actively enrolled in this course.`
      });
    }

    // 6. Check for prior attendance log in this session (Time In / Time Out logic)
    const duplicateCheck = await db.query(
      `SELECT id, status, scanned_at, tapped_in, tapped_out
       FROM attendance_logs
       WHERE session_id = $1 AND student_id = $2
       ORDER BY scanned_at DESC LIMIT 1`,
      [session_id, student.id]
    );

    // 7. Scenario-Based Ingestion Controller (Time In vs Anti-Spam Cooldown vs Time Out)
    if (duplicateCheck.rowCount > 0) {
      const priorLog = duplicateCheck.rows[0];
      const timeInDate = new Date(priorLog.tapped_in || priorLog.scanned_at);
      const now = new Date();
      const elapsedSinceInMins = Math.floor((now - timeInDate) / (1000 * 60));

      // Scenario 3: Accidental Double-Tap Anti-Spam Cooldown (< 30 mins)
      if (elapsedSinceInMins < 30) {
        const elapsedSecs = Math.floor((now - timeInDate) / 1000);
        const remainingSecs = Math.max(1, 1800 - elapsedSecs);
        const remainingMins = Math.ceil(remainingSecs / 60);
        return res.status(409).json({
          success: false,
          action: 'COOLDOWN_ACTIVE',
          mode: 'COOLDOWN_ACTIVE',
          status: 'COOLDOWN',
          remainingSecs,
          message: `Card already checked in at ${timeInDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Double-tap cooldown active: please wait ${remainingMins} min(s) to tap out.`,
          tapped_in: priorLog.tapped_in || priorLog.scanned_at,
          student: {
            id: student.id,
            full_name: student.full_name,
            student_id: student.student_id,
            program: student.program,
            year_level: student.year_level
          }
        });
      }

      // Scenario: Already completed Time Out
      if (priorLog.tapped_out) {
        return res.status(409).json({
          success: false,
          action: 'ALREADY_COMPLETED',
          mode: 'ALREADY_COMPLETED',
          message: `Student ${student.full_name} has already recorded Time Out for this session.`,
          tapped_in: priorLog.tapped_in,
          tapped_out: priorLog.tapped_out,
          student: {
            id: student.id,
            full_name: student.full_name,
            student_id: student.student_id,
            program: student.program,
            year_level: student.year_level
          }
        });
      }

      // Scenario 4 & 5: Valid Tap Out (elapsed >= 30 mins)
      // Preserve initial PRESENT / LATE status instead of overwriting with COMPLETED
      const preservedStatus = priorLog.status === 'LATE' ? 'LATE' : 'PRESENT';
      const updateRes = await db.query(
        `UPDATE attendance_logs 
         SET tapped_out = NOW(), status = $2
         WHERE id = $1
         RETURNING id, session_id, student_id, status, scanned_at, tapped_in, tapped_out`,
        [priorLog.id, preservedStatus]
      );

      return res.status(200).json({
        success: true,
        action: 'TIME_OUT',
        status: preservedStatus,
        message: `Verified: ${student.full_name} — Time Out recorded (${preservedStatus}).`,
        student: {
          id: student.id,
          full_name: student.full_name,
          student_id: student.student_id,
          program: student.program,
          year_level: student.year_level
        },
        log: updateRes.rows[0]
      });
    }

    // Scenario 1 & 2: First Tap (Time In)
    const startedAt = sessionRes.rows[0].started_at ? new Date(sessionRes.rows[0].started_at) : new Date();
    const now = new Date();
    const elapsedFromStartMins = Math.floor((now - startedAt) / (1000 * 60));
    const graceMins = sessionRes.rows[0].grace_period_mins || 15;
    const isLate = elapsedFromStartMins > graceMins;
    const finalStatus = isLate ? 'LATE' : 'PRESENT';
    const lateMinutes = isLate ? elapsedFromStartMins - graceMins : 0;

    const logRes = await db.query(
      `INSERT INTO attendance_logs (session_id, student_id, card_uid_hash, status, scanned_at, tapped_in)
       VALUES ($1, $2, $3, $4, NOW(), NOW())
       RETURNING id, session_id, student_id, status, scanned_at, tapped_in, tapped_out`,
      [session_id, student.id, cardHash, finalStatus]
    );

    return res.status(201).json({
      success: true,
      action: 'TIME_IN',
      status: finalStatus,
      late_minutes: lateMinutes,
      message: isLate ? `Verified: ${student.full_name} — Late Tap In (${lateMinutes}m past grace)` : `Verified: ${student.full_name} — Time In (PRESENT)`,
      student: {
        id: student.id,
        full_name: student.full_name,
        student_id: student.student_id,
        program: student.program,
        year_level: student.year_level
      },
      log: logRes.rows[0]
    });
  } catch (error) {
    console.error('[Attendance Scan Error]:', error);
    return res.status(500).json({ success: false, message: 'Internal attendance scanning error.' });
  }
});

/**
 * GET /api/attendance/session/:session_id/logs
 * Retrieves real-time tap stream for a live session.
 */
router.get('/session/:session_id/logs', async (req, res) => {
  const { session_id } = req.params;

  try {
    const logsRes = await db.query(
      `SELECT al.id, al.scanned_at, al.status,
              s.id AS student_id_uuid, s.full_name, s.student_id AS student_number,
              s.program, s.year_level
       FROM attendance_logs al
       JOIN students s ON al.student_id = s.id
       WHERE al.session_id = $1
       ORDER BY al.scanned_at DESC`,
      [session_id]
    );

    return res.json({
      success: true,
      count: logsRes.rowCount,
      logs: logsRes.rows
    });
  } catch (error) {
    console.error('[Get Session Logs Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve attendance logs.' });
  }
});



/**
 * GET /api/attendance/sessions/course/:course_id
 * Retrieves historical session archive with attendance statistics.
 */
router.get('/sessions/course/:course_id', async (req, res) => {
  const { course_id } = req.params;
  try {
    const sessionsRes = await db.query(
      `SELECT s.id, s.course_id, s.started_at, s.ended_at, s.is_active,
              COUNT(DISTINCT l.id)::int AS total_taps,
              COUNT(DISTINCT CASE WHEN l.status = 'PRESENT' THEN l.id END)::int AS present_count,
              COUNT(DISTINCT CASE WHEN l.status = 'LATE' THEN l.id END)::int AS late_count
       FROM attendance_sessions s
       LEFT JOIN attendance_logs l ON s.id = l.session_id
       WHERE s.course_id = $1
       GROUP BY s.id
       ORDER BY s.started_at DESC`,
      [course_id]
    );

    return res.json({
      success: true,
      sessions: sessionsRes.rows
    });
  } catch (error) {
    console.error('[Get Course Sessions Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve session archive.' });
  }
});

module.exports = router;

