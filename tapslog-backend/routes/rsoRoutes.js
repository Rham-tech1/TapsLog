const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../config/db');
const { decryptCardUid } = require('../utils/security');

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

// ============================================================
// CORE RSO GOVERNANCE & MEMBERSHIP ENDPOINTS
// ============================================================

/**
 * GET /api/rso/list
 * Returns all RSO entities with advisor details and member count.
 */
router.get('/list', async (req, res) => {
  try {
    const listRes = await db.query(
      `SELECT r.id, r.name, r.abbreviation, r.description, r.logo_url, r.department, r.advisor_id,
              u.email AS advisor_email, t.full_name AS advisor_name,
              COUNT(m.id)::int AS member_count
       FROM rso_entities r
       LEFT JOIN users u ON r.advisor_id = u.id
       LEFT JOIN teachers t ON u.id = t.user_id
       LEFT JOIN rso_memberships m ON r.id = m.rso_id
       GROUP BY r.id, r.advisor_id, u.email, t.full_name
       ORDER BY r.name ASC`
    );

    return res.json({ success: true, organizations: listRes.rows });
  } catch (error) {
    console.error('[Get RSO List Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve organizations.' });
  }
});

/**
 * GET /api/rso/student-membership/:userId
 * Returns active RSO membership with tier and organization badge details.
 * Prioritizes active officer assignment from rso_positions so unassigned officers don't retain phantom badges.
 */
router.get('/student-membership/:userId', async (req, res) => {
  const { userId } = req.params;
  try {
    let uid = userId;
    const stuCheck = await db.query(
      'SELECT user_id FROM students WHERE id = $1 OR student_id = $1 OR user_id = $1',
      [userId]
    );
    if (stuCheck.rowCount > 0) uid = stuCheck.rows[0].user_id;

    // Check if user currently holds an assigned position in rso_positions
    const posRes = await db.query(
      `SELECT rp.id AS position_id, rp.position_title AS position, rp.tier,
              r.id AS rso_id, r.name AS rso_name, r.abbreviation AS rso_abbreviation, r.logo_url
       FROM rso_positions rp
       JOIN rso_entities r ON rp.rso_id = r.id
       WHERE rp.holder_user_id = $1
       LIMIT 1`,
      [uid]
    );

    if (posRes.rowCount > 0) {
      return res.json({ success: true, membership: posRes.rows[0] });
    }

    // Fallback: check rso_memberships (excluding officer titles that require rso_positions assignment)
    const memRes = await db.query(
      `SELECT rm.id, rm.position, rm.joined_at,
              r.id AS rso_id, r.name AS rso_name, r.abbreviation AS rso_abbreviation, r.logo_url,
              'COORDINATING' AS tier
       FROM rso_memberships rm
       JOIN rso_entities r ON rm.rso_id = r.id
       WHERE rm.user_id = $1
         AND rm.position NOT IN ('President', 'Internal Vice President', 'External Vice President', 'Secretary', 'Treasurer', 'Auditor')
       ORDER BY rm.joined_at DESC LIMIT 1`,
      [uid]
    );

    if (memRes.rowCount === 0) {
      return res.json({ success: true, membership: null });
    }

    return res.json({ success: true, membership: memRes.rows[0] });
  } catch (err) {
    console.error('[Get Student RSO Membership Error]:', err);
    return res.status(500).json({ success: false, message: 'Failed to fetch student RSO details.' });
  }
});

/**
 * GET /api/rso/my-membership
 * Check if the requesting user has any active RSO membership or advisor role.
 * Query param: ?user_id=UUID
 */
router.get('/my-membership', async (req, res) => {
  const { user_id } = req.query;

  if (!user_id) {
    return res.status(400).json({ success: false, message: 'user_id query parameter is required.' });
  }

  try {
    const membershipRes = await db.query(
      `SELECT id FROM rso_memberships WHERE user_id = $1 LIMIT 1`,
      [user_id]
    );

    const advisorRes = await db.query(
      `SELECT id FROM rso_entities WHERE advisor_id = $1 LIMIT 1`,
      [user_id]
    );

    const posRes = await db.query(
      `SELECT id FROM rso_positions WHERE holder_user_id = $1 LIMIT 1`,
      [user_id]
    );

    const hasMembership = membershipRes.rowCount > 0 || advisorRes.rowCount > 0 || posRes.rowCount > 0;
    return res.json({ success: true, hasMembership });
  } catch (error) {
    console.error('[My Membership Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to check membership status.' });
  }
});

/**
 * POST /api/rso/create & POST /api/rso
 * Admin creates a new RSO entity and auto-seeds default executive hierarchy.
 */
const createRsoHandler = async (req, res) => {
  const { name, abbreviation, description, department, advisor_passcode } = req.body;

  if (!name || !abbreviation) {
    return res.status(400).json({ success: false, message: 'name and abbreviation are required.' });
  }

  try {
    const rsoRes = await db.query(
      `INSERT INTO rso_entities (name, abbreviation, description, department, advisor_passcode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        name.trim(),
        abbreviation.trim().toUpperCase(),
        description || '',
        department || '',
        advisor_passcode || null
      ]
    );

    const newRso = rsoRes.rows[0];

    // Auto-seed default executive positions
    const defaults = [
      { title: 'President', tier: 'EXECUTIVE', order: 1 },
      { title: 'Internal Vice President', tier: 'EXECUTIVE', order: 2 },
      { title: 'External Vice President', tier: 'EXECUTIVE', order: 3 },
      { title: 'Secretary', tier: 'EXECUTIVE', order: 4 },
      { title: 'Treasurer', tier: 'EXECUTIVE', order: 5 },
      { title: 'Auditor', tier: 'EXECUTIVE', order: 6 },
    ];
    for (const pos of defaults) {
      await db.query(
        `INSERT INTO rso_positions (rso_id, position_title, tier, is_custom, sort_order)
         VALUES ($1, $2, $3, FALSE, $4) ON CONFLICT (rso_id, position_title) DO NOTHING`,
        [newRso.id, pos.title, pos.tier, pos.order]
      );
    }
    return res.status(201).json({ success: true, organization: newRso });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'An RSO with this abbreviation already exists.' });
    }
    console.error('[Create RSO Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to create RSO: ' + error.message });
  }
};

router.post('/create', createRsoHandler);
router.post('/', createRsoHandler);

/**
 * POST /api/rso/:rso_id/assign-advisor
 * Admin assigns a faculty member as advisor to an RSO.
 */
router.post('/:rso_id/assign-advisor', async (req, res) => {
  const { rso_id } = req.params;
  const { user_id } = req.body;

  if (!user_id) {
    return res.status(400).json({ success: false, message: 'user_id is required.' });
  }

  try {
    const userCheck = await db.query(
      `SELECT u.role, t.full_name FROM users u
       LEFT JOIN teachers t ON u.id = t.user_id
       WHERE u.id = $1`,
      [user_id]
    );

    if (userCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    if (userCheck.rows[0].role !== 'TEACHER') {
      return res.status(403).json({ success: false, message: 'Only faculty accounts can be assigned as RSO advisors.' });
    }

    const advisorName = userCheck.rows[0].full_name;

    await db.query('UPDATE rso_entities SET advisor_id = $1 WHERE id = $2', [user_id, rso_id]);

    await db.query(
      `INSERT INTO rso_memberships (rso_id, user_id, position, joined_at)
       VALUES ($1, $2, 'Adviser', NOW())
       ON CONFLICT (rso_id, user_id) DO UPDATE SET position = 'Adviser'`,
      [rso_id, user_id]
    );

    return res.json({
      success: true,
      message: `${advisorName || 'Faculty'} assigned as RSO Advisor successfully.`
    });
  } catch (error) {
    console.error('[Assign Advisor Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to assign advisor.' });
  }
});

/**
 * POST /api/rso/:rso_id/claim-advisor
 * Faculty claims organization leadership using designated passcode.
 */
router.post('/:rso_id/claim-advisor', async (req, res) => {
  const { rso_id } = req.params;
  const { user_id, passcode } = req.body;

  if (!user_id || !passcode) {
    return res.status(400).json({ success: false, message: 'user_id and passcode are required.' });
  }

  try {
    const userCheck = await db.query('SELECT role FROM users WHERE id = $1', [user_id]);
    if (userCheck.rowCount === 0 || userCheck.rows[0].role !== 'TEACHER') {
      return res.status(403).json({
        success: false,
        message: 'Only faculty accounts (TEACHER) can claim RSO advisership.'
      });
    }

    const rsoCheck = await db.query(
      'SELECT id, name, advisor_passcode, advisor_id FROM rso_entities WHERE id = $1',
      [rso_id]
    );

    if (rsoCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'RSO entity not found.' });
    }

    const rso = rsoCheck.rows[0];
    if (rso.advisor_passcode !== passcode.trim()) {
      return res.status(401).json({ success: false, message: 'Invalid advisor passcode.' });
    }

    await db.query('UPDATE rso_entities SET advisor_id = $1 WHERE id = $2', [user_id, rso_id]);

    await db.query(
      `INSERT INTO rso_memberships (rso_id, user_id, position, joined_at)
       VALUES ($1, $2, 'Adviser', NOW())
       ON CONFLICT (rso_id, user_id) DO UPDATE SET position = 'Adviser'`,
      [rso_id, user_id]
    );

    return res.json({
      success: true,
      message: `Successfully verified as Lead Faculty Adviser for ${rso.name}.`
    });
  } catch (error) {
    console.error('[Claim Advisor Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to claim advisership.' });
  }
});

/**
 * GET /api/rso/:rso_id/hierarchy
 * Returns organizational breakdown ordered by hierarchy rank.
 */
router.get('/:rso_id/hierarchy', async (req, res) => {
  const { rso_id } = req.params;

  try {
    const hierarchyRes = await db.query(
      `SELECT m.id AS membership_id, m.position, m.joined_at,
              u.id AS user_id, u.email, u.role,
              COALESCE(t.full_name, s.full_name, 'Member') AS full_name,
              s.student_id AS student_number, s.program
       FROM rso_memberships m
       JOIN users u ON m.user_id = u.id
       LEFT JOIN teachers t ON u.id = t.user_id
       LEFT JOIN students s ON u.id = s.user_id
       WHERE m.rso_id = $1
       ORDER BY
         CASE m.position
           WHEN 'Adviser' THEN 1
           WHEN 'President' THEN 2
           WHEN 'Internal Vice President' THEN 3
           WHEN 'External Vice President' THEN 4
           WHEN 'Secretary' THEN 5
           WHEN 'Treasurer' THEN 6
           WHEN 'Auditor' THEN 7
           ELSE 8
         END ASC,
         m.joined_at ASC`,
      [rso_id]
    );

    return res.json({ success: true, hierarchy: hierarchyRes.rows });
  } catch (error) {
    console.error('[Get RSO Hierarchy Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to load organizational hierarchy.' });
  }
});

/**
 * PATCH /api/rso/:rso_id/member-role
 * Elevates or changes member position.
 */
router.patch('/:rso_id/member-role', async (req, res) => {
  const { rso_id } = req.params;
  const { user_id, new_position } = req.body;

  const validPositions = ['Member', 'Committee Head', 'Vice President', 'President', 'Adviser'];
  if (!validPositions.includes(new_position)) {
    return res.status(400).json({ success: false, message: `Position must be one of: ${validPositions.join(', ')}` });
  }

  try {
    const updateRes = await db.query(
      `UPDATE rso_memberships
       SET position = $1
       WHERE rso_id = $2 AND user_id = $3
       RETURNING *`,
      [new_position, rso_id, user_id]
    );

    if (updateRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Membership record not found.' });
    }

    return res.json({ success: true, message: `Position updated to ${new_position}.`, membership: updateRes.rows[0] });
  } catch (error) {
    console.error('[Update RSO Role Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to update member role.' });
  }
});

/**
 * POST /api/rso/:rso_id/events
 * Creates a campus event under an RSO with support for end_time and targeting options.
 */
router.post('/:rso_id/events', async (req, res) => {
  const { rso_id } = req.params;
  const {
    name,
    description,
    event_date,
    event_time,
    end_time,
    location,
    target_department,
    target_year_level,
    created_by
  } = req.body;

  if (!name || !event_date) {
    return res.status(400).json({ success: false, message: 'name and event_date are required.' });
  }

  try {
    // If created_by is omitted, fall back to the RSO advisor or first active admin user
    let creatorId = created_by;
    if (!creatorId) {
      const rsoCheck = await db.query('SELECT advisor_id FROM rso_entities WHERE id = $1', [rso_id]);
      if (rsoCheck.rowCount > 0 && rsoCheck.rows[0].advisor_id) {
        creatorId = rsoCheck.rows[0].advisor_id;
      } else {
        const anyUser = await db.query('SELECT id FROM users LIMIT 1');
        creatorId = anyUser.rows[0]?.id;
      }
    }

    const eventRes = await db.query(
      `INSERT INTO rso_events (
        rso_id, name, description, event_date, event_time, end_time,
        location, target_department, target_year_level, created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        rso_id,
        name.trim(),
        description || '',
        event_date,
        event_time || '13:00',
        end_time || '17:00',
        location || 'St. Thomas Hall',
        target_department || 'All Departments',
        target_year_level || 'All Year Levels',
        creatorId
      ]
    );

    return res.status(201).json({ success: true, event: eventRes.rows[0] });
  } catch (error) {
    console.error('[Create RSO Event Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to create event: ' + error.message });
  }
});

/**
 * GET /api/rso/:rso_id/events
 * Lists events organized by an RSO with attendance count.
 */
router.get('/:rso_id/events', async (req, res) => {
  const { rso_id } = req.params;

  try {
    const eventsRes = await db.query(
      `SELECT e.*, 
              COUNT(DISTINCT ea.id)::int AS attendance_count,
              (
                SELECT COUNT(*)::int FROM students s
                WHERE (
                  e.target_department IS NULL 
                  OR e.target_department = 'All Departments' 
                  OR s.department = e.target_department
                  OR s.program ILIKE '%' || e.target_department || '%'
                )
                AND (
                  e.target_year_level IS NULL 
                  OR e.target_year_level = 'All Year Levels' 
                  OR e.target_year_level = 'All'
                  OR s.year_level = CASE 
                    WHEN e.target_year_level ILIKE '1%' THEN 1
                    WHEN e.target_year_level ILIKE '2%' THEN 2
                    WHEN e.target_year_level ILIKE '3%' THEN 3
                    WHEN e.target_year_level ILIKE '4%' THEN 4
                    ELSE s.year_level
                  END
                )
              ) AS expected_count
       FROM rso_events e
       LEFT JOIN rso_event_attendance ea ON e.id = ea.event_id
       WHERE e.rso_id = $1
       GROUP BY e.id
       ORDER BY e.event_date DESC, e.event_time DESC`,
      [rso_id]
    );

    return res.json({ success: true, events: eventsRes.rows });
  } catch (error) {
    console.error('[Get RSO Events Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to load events.' });
  }
});

/**
 * PATCH /api/rso/events/:event_id/archive
 * Toggles an event's archive status (Active <-> Archived).
 */
router.patch('/events/:event_id/archive', async (req, res) => {
  const { event_id } = req.params;
  try {
    const current = await db.query('SELECT is_archived, name FROM rso_events WHERE id = $1', [event_id]);
    if (current.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Campus event not found.' });
    }
    const nextState = !current.rows[0].is_archived;
    const updateRes = await db.query(
      'UPDATE rso_events SET is_archived = $1 WHERE id = $2 RETURNING id, name, is_archived',
      [nextState, event_id]
    );
    return res.json({
      success: true,
      message: nextState ? `Event "${current.rows[0].name}" moved to archives.` : `Event "${current.rows[0].name}" restored to active list.`,
      event: updateRes.rows[0]
    });
  } catch (error) {
    console.error('[Archive Event Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to toggle event archive status.' });
  }
});

// ============================================================
// 2-TAP NFC EVENT SCAN ENGINE & ROSTER ENDPOINTS
// ============================================================

/**
 * POST /api/rso/events/:event_id/scan
 * Ingests an NFC tap for an extracurricular event.
 * Supports complete 2-Tap workflow:
 * - Tap 1 (no record): Logs TIME IN, status = 'ATTENDED'
 * - Tap rapid (< 2 mins): Anti-spam cooldown alert with countdown
 * - Tap 2 (after cooldown): Logs TIME OUT (tapped_out = NOW()), status = 'COMPLETED'
 * - Tap 3+ (already completed): Returns ALREADY_COMPLETED notification
 */
router.post('/events/:event_id/scan', async (req, res) => {
  const { event_id } = req.params;
  const { card_uid } = req.body;

  if (!card_uid) {
    return res.status(400).json({ success: false, message: 'card_uid is required.' });
  }

  try {
    // Check if event exists and if it is archived or sealed
    const eventCheck = await db.query('SELECT name, is_verified, adviser_signed_at, is_archived FROM rso_events WHERE id = $1', [event_id]);
    if (eventCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Campus event not found.' });
    }
    const evt = eventCheck.rows[0];
    if (evt.is_archived) {
      return res.status(403).json({
        success: false,
        action: 'EVENT_ARCHIVED',
        message: `Attendance tap rejected: "${evt.name}" has been archived and is closed to attendance taps.`
      });
    }
    if (evt.is_verified || evt.adviser_signed_at) {
      return res.status(403).json({
        success: false,
        action: 'EVENT_SEALED',
        message: `Attendance for "${evt.name}" has been officially sealed by the faculty adviser and is closed to further taps.`
      });
    }

    const cardResolved = await resolveCardUser(card_uid);

    if (!cardResolved) {
      return res.status(404).json({ success: false, message: 'Unrecognized or inactive NFC card.' });
    }

    const userId = cardResolved.userId;
    const cardHash = cardResolved.cardHash;

    const userRes = await db.query(
      `SELECT u.id, u.email, u.role,
              COALESCE(s.full_name, t.full_name, 'TapsLog User') AS full_name,
              s.student_id AS student_number,
              s.program, s.year_level,
              COALESCE((SELECT c.section FROM course_enrollments ce JOIN courses c ON ce.course_id = c.id WHERE ce.student_id = s.id LIMIT 1), 'General') AS section
       FROM users u
       LEFT JOIN students s ON u.id = s.user_id
       LEFT JOIN teachers t ON u.id = t.user_id
       WHERE u.id = $1`,
      [userId]
    );

    if (userRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User account not found.' });
    }

    const userInfo = userRes.rows[0];

    // Check existing attendance record for this event and user
    const existingCheck = await db.query(
      `SELECT id, tapped_at, tapped_out, status
       FROM rso_event_attendance
       WHERE event_id = $1 AND user_id = $2`,
      [event_id, userId]
    );

    const now = new Date();
    const timeFormatted = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // ── SCENARIO A: Second Tap or Subsequent Tap ──
    if (existingCheck.rowCount > 0) {
      const priorLog = existingCheck.rows[0];
      const timeInDate = new Date(priorLog.tapped_at);
      const elapsedMins = Math.floor((now - timeInDate) / (1000 * 60));

      // 1. Anti-spam rapid double-tap cooldown (< 2 mins)
      if (elapsedMins < 2 && !priorLog.tapped_out) {
        const remainingSecs = Math.max(1, 120 - Math.floor((now - timeInDate) / 1000));
        return res.status(409).json({
          success: false,
          action: 'COOLDOWN_ACTIVE',
          mode: 'COOLDOWN_ACTIVE',
          status: 'COOLDOWN',
          message: `${userInfo.full_name} is already checked in. Cooldown active: please wait ${remainingSecs}s to tap out.`,
          user: userInfo,
          tapped_at: priorLog.tapped_at,
          time: timeFormatted
        });
      }

      // 2. Already completed both Time In and Time Out
      if (priorLog.tapped_out) {
        return res.status(409).json({
          success: false,
          action: 'ALREADY_COMPLETED',
          mode: 'ALREADY_COMPLETED',
          status: 'COMPLETED',
          message: `${userInfo.full_name} has already completed attendance (Timed In & Out).`,
          user: userInfo,
          tapped_at: priorLog.tapped_at,
          tapped_out: priorLog.tapped_out,
          time: timeFormatted
        });
      }

      // 3. Valid Tap 2: TIME OUT
      const updateRes = await db.query(
        `UPDATE rso_event_attendance
         SET tapped_out = NOW(), status = 'COMPLETED'
         WHERE id = $1
         RETURNING id, event_id, user_id, tapped_at, tapped_out, status`,
        [priorLog.id]
      );

      return res.status(200).json({
        success: true,
        action: 'TIME_OUT',
        mode: 'TIME_OUT',
        status: 'COMPLETED',
        message: `Verified: ${userInfo.full_name} — Time Out recorded.`,
        user: userInfo,
        tapped_at: priorLog.tapped_at,
        tapped_out: updateRes.rows[0].tapped_out,
        time: timeFormatted
      });
    }

    // ── SCENARIO B: First Tap (TIME IN) ──
    const insertRes = await db.query(
      `INSERT INTO rso_event_attendance (event_id, user_id, card_uid_hash, tapped_at, status)
       VALUES ($1, $2, $3, NOW(), 'ATTENDED')
       RETURNING id, event_id, user_id, tapped_at, status`,
      [event_id, userId, cardHash]
    );

    return res.status(201).json({
      success: true,
      action: 'TIME_IN',
      mode: 'TIME_IN',
      status: 'PRESENT',
      message: `Verified: ${userInfo.full_name} — Time In recorded.`,
      user: userInfo,
      tapped_at: insertRes.rows[0].tapped_at,
      time: timeFormatted
    });
  } catch (error) {
    console.error('[RSO Event Scan Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to record event attendance tap.' });
  }
});

// ============================================================
// FLAT-PATH ALIASES — for Postman compatibility
// ============================================================

/** POST /api/rso/assign-advisor */
router.post('/assign-advisor', async (req, res) => {
  let rso_id = req.body.rso_id || req.query.rso_id || req.body.rsoId || req.query.rsoId || req.body.organization_id || req.body.id;
  let user_id = req.body.user_id || req.query.user_id || req.body.userId || req.query.userId || req.body.teacher_id || req.body.teacherId;

  if (!rso_id) {
    const firstRso = await db.query('SELECT id FROM rso_entities ORDER BY created_at ASC LIMIT 1');
    if (firstRso.rowCount > 0) rso_id = firstRso.rows[0].id;
  }

  if (!rso_id || !user_id) {
    return res.status(400).json({ success: false, message: 'rso_id and user_id are required.' });
  }

  try {
    const userCheck = await db.query(
      `SELECT u.role, t.full_name FROM users u
       LEFT JOIN teachers t ON u.id = t.user_id
       WHERE u.id = $1`,
      [user_id]
    );

    if (userCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const advisorName = userCheck.rows[0].full_name;

    await db.query('UPDATE rso_entities SET advisor_id = $1 WHERE id = $2', [user_id, rso_id]);

    await db.query(
      `INSERT INTO rso_memberships (rso_id, user_id, position, joined_at)
       VALUES ($1, $2, 'Adviser', NOW())
       ON CONFLICT (rso_id, user_id) DO UPDATE SET position = 'Adviser'`,
      [rso_id, user_id]
    );

    return res.json({
      success: true,
      message: `${advisorName || 'Faculty'} assigned as RSO Advisor successfully.`
    });
  } catch (error) {
    console.error('[Assign Advisor Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to assign advisor.' });
  }
});

/** GET /api/rso/hierarchy */
router.get('/hierarchy', async (req, res) => {
  let rso_id = req.query.rso_id || req.query.rsoId || req.query.organization_id || req.query.id;

  if (!rso_id) {
    const firstRso = await db.query('SELECT id FROM rso_entities ORDER BY created_at ASC LIMIT 1');
    if (firstRso.rowCount > 0) rso_id = firstRso.rows[0].id;
  }

  if (!rso_id) {
    return res.status(400).json({ success: false, message: 'rso_id query parameter is required.' });
  }

  try {
    const hierarchyRes = await db.query(
      `SELECT m.id AS membership_id, m.position, m.joined_at,
              u.id AS user_id, u.email, u.role,
              COALESCE(t.full_name, s.full_name, 'Member') AS full_name,
              s.student_id AS student_number, s.program
       FROM rso_memberships m
       JOIN users u ON m.user_id = u.id
       LEFT JOIN teachers t ON u.id = t.user_id
       LEFT JOIN students s ON u.id = s.user_id
       WHERE m.rso_id = $1
       ORDER BY
         CASE m.position
           WHEN 'Adviser' THEN 1
           WHEN 'President' THEN 2
           WHEN 'Internal Vice President' THEN 3
           WHEN 'External Vice President' THEN 4
           WHEN 'Secretary' THEN 5
           WHEN 'Treasurer' THEN 6
           WHEN 'Auditor' THEN 7
           ELSE 8
         END ASC,
         m.joined_at ASC`,
      [rso_id]
    );

    return res.json({ success: true, hierarchy: hierarchyRes.rows });
  } catch (error) {
    console.error('[Get RSO Hierarchy Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to load organizational hierarchy.' });
  }
});

/** POST /api/rso/events/create */
router.post('/events/create', async (req, res) => {
  let { rso_id, name, description, event_date, event_time, end_time, location, target_department, target_year_level, created_by } = req.body;

  if (!rso_id) {
    const firstRso = await db.query('SELECT id FROM rso_entities ORDER BY created_at ASC LIMIT 1');
    if (firstRso.rowCount > 0) rso_id = firstRso.rows[0].id;
  }

  if (!rso_id || !name || !event_date) {
    return res.status(400).json({ success: false, message: 'rso_id, name, and event_date are required.' });
  }

  try {
    let creatorId = created_by;
    if (!creatorId) {
      const anyUser = await db.query('SELECT id FROM users LIMIT 1');
      creatorId = anyUser.rows[0]?.id;
    }

    const eventRes = await db.query(
      `INSERT INTO rso_events (
        rso_id, name, description, event_date, event_time, end_time,
        location, target_department, target_year_level, created_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING *`,
      [
        rso_id,
        name.trim(),
        description || '',
        event_date,
        event_time || '13:00',
        end_time || '17:00',
        location || 'St. Thomas Hall',
        target_department || 'All Departments',
        target_year_level || 'All Year Levels',
        creatorId
      ]
    );

    return res.status(201).json({ success: true, event: eventRes.rows[0] });
  } catch (error) {
    console.error('[Create RSO Event Flat Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to create event: ' + error.message });
  }
});

// ============================================================
// POSITION & HIERARCHY MANAGEMENT
// ============================================================

/**
 * GET /api/rso/:rso_id/positions
 */
router.get('/:rso_id/positions', async (req, res) => {
  const { rso_id } = req.params;
  try {
    const posRes = await db.query(
      `SELECT rp.id, rp.rso_id, rp.position_title, rp.tier, rp.is_custom, rp.sort_order, rp.holder_user_id,
              rp.parent_officer_id,
              u.email AS holder_email,
              COALESCE(s.full_name, t.full_name) AS holder_name,
              s.student_id AS holder_student_number,
              s.program AS holder_program
       FROM rso_positions rp
       LEFT JOIN users u ON rp.holder_user_id = u.id
       LEFT JOIN students s ON u.id = s.user_id
       LEFT JOIN teachers t ON u.id = t.user_id
       WHERE rp.rso_id = $1
       ORDER BY
         CASE rp.tier
           WHEN 'EXECUTIVE' THEN 1
           WHEN 'COORDINATING' THEN 2
           ELSE 3
         END,
         rp.sort_order ASC,
         rp.created_at ASC`,
      [rso_id]
    );
    return res.json({ success: true, positions: posRes.rows });
  } catch (error) {
    console.error('[Get RSO Positions Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to load positions.' });
  }
});

/**
 * POST /api/rso/position/add
 */
router.post('/position/add', async (req, res) => {
  const { rso_id, position_title, tier, parent_officer_id } = req.body;
  const rawHolder = req.body.holder_user_id !== undefined ? req.body.holder_user_id : (req.body.user_id !== undefined ? req.body.user_id : (req.body.userId !== undefined ? req.body.userId : (req.body.student_id !== undefined ? req.body.student_id : req.body.studentId)));

  if (!rso_id || !position_title) {
    return res.status(400).json({ success: false, message: 'rso_id and position_title are required.' });
  }

  try {
    let resolvedHolderId = rawHolder || null;
    if (rawHolder) {
      const stuCheck = await db.query('SELECT user_id FROM students WHERE id = $1 OR student_id = $1 OR user_id = $1', [rawHolder]);
      if (stuCheck.rowCount > 0) resolvedHolderId = stuCheck.rows[0].user_id;
    }

    const posRes = await db.query(
      `INSERT INTO rso_positions (rso_id, position_title, tier, is_custom, holder_user_id, parent_officer_id, sort_order)
       VALUES ($1, $2, $3, TRUE, $4, $5, 99)
       RETURNING *`,
      [rso_id, position_title.trim(), (tier || 'COORDINATING').toUpperCase(), resolvedHolderId, parent_officer_id || null]
    );

    if (resolvedHolderId) {
      await db.query(
        `INSERT INTO rso_memberships (rso_id, user_id, position, joined_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (rso_id, user_id) DO UPDATE SET position = $3`,
        [rso_id, resolvedHolderId, position_title.trim()]
      );
    }

    return res.status(201).json({ success: true, position: posRes.rows[0] });
  } catch (error) {
    console.error('[Add RSO Position Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to create position.' });
  }
});

/**
 * PATCH /api/rso/position/:id
 * Updates position title, tier, parent officer, or occupant.
 * Synchronizes rso_memberships: if unassigned, removes officer row from rso_memberships!
 */
router.patch('/position/:id', async (req, res) => {
  const { id } = req.params;
  const { position_title, tier, parent_officer_id } = req.body;
  const rawHolder = req.body.holder_user_id !== undefined ? req.body.holder_user_id : (req.body.user_id !== undefined ? req.body.user_id : (req.body.userId !== undefined ? req.body.userId : (req.body.student_id !== undefined ? req.body.student_id : req.body.studentId)));

  try {
    let resolvedHolderId = rawHolder;
    if (rawHolder && rawHolder !== '') {
      const stuCheck = await db.query('SELECT user_id FROM students WHERE id = $1 OR student_id = $1 OR user_id = $1', [rawHolder]);
      if (stuCheck.rowCount > 0) resolvedHolderId = stuCheck.rows[0].user_id;
    } else if (rawHolder === '' || rawHolder === null) {
      resolvedHolderId = null;
    }

    const updates = [];
    const values = [];
    let idx = 1;
    if (position_title !== undefined) {
      updates.push("position_title = $" + idx);
      values.push(position_title.trim());
      idx++;
    }
    if (tier !== undefined) {
      updates.push("tier = $" + idx);
      values.push(tier.toUpperCase());
      idx++;
    }
    if (parent_officer_id !== undefined) {
      updates.push("parent_officer_id = $" + idx);
      values.push(parent_officer_id || null);
      idx++;
    }
    if (rawHolder !== undefined) {
      updates.push("holder_user_id = $" + idx);
      values.push(resolvedHolderId || null);
      idx++;
    }

    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: 'No fields provided to update.' });
    }
    values.push(id);
    const sql = "UPDATE rso_positions SET " + updates.join(', ') + " WHERE id = $" + idx + " RETURNING *";
    const posRes = await db.query(sql, values);
    if (posRes.rowCount === 0) return res.status(404).json({ success: false, message: 'Position not found.' });

    const pos = posRes.rows[0];
    if (resolvedHolderId) {
      await db.query(
        `INSERT INTO rso_memberships (rso_id, user_id, position, joined_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (rso_id, user_id) DO UPDATE SET position = $3`,
        [pos.rso_id, resolvedHolderId, pos.position_title]
      );
    } else if (rawHolder === null || rawHolder === '') {
      // Unassign officer: clear corresponding membership record
      await db.query(
        `DELETE FROM rso_memberships WHERE rso_id = $1 AND position = $2`,
        [pos.rso_id, pos.position_title]
      );
    }

    return res.json({ success: true, position: pos });
  } catch (error) {
    console.error('[Update RSO Position Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to update position: ' + error.message });
  }
});

/**
 * DELETE /api/rso/position/:id
 */
router.delete('/position/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const posRes = await db.query('SELECT * FROM rso_positions WHERE id = $1', [id]);
    if (posRes.rowCount === 0) return res.status(404).json({ success: false, message: 'Position not found.' });
    const pos = posRes.rows[0];

    if (!pos.is_custom) {
      return res.status(400).json({ success: false, message: 'Core executive positions cannot be deleted. You may unassign the occupant instead.' });
    }

    await db.query('DELETE FROM rso_positions WHERE id = $1', [id]);
    if (pos.holder_user_id) {
      await db.query('DELETE FROM rso_memberships WHERE rso_id = $1 AND user_id = $2 AND position = $3', [pos.rso_id, pos.holder_user_id, pos.position_title]);
    }
    return res.json({ success: true, message: 'Position removed.' });
  } catch (error) {
    console.error('[Delete RSO Position Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete position.' });
  }
});

/**
 * POST /api/rso/:rso_id/seed-positions
 */
router.post('/:rso_id/seed-positions', async (req, res) => {
  const { rso_id } = req.params;
  try {
    const defaults = [
      { title: 'President', tier: 'EXECUTIVE', order: 1 },
      { title: 'Internal Vice President', tier: 'EXECUTIVE', order: 2 },
      { title: 'External Vice President', tier: 'EXECUTIVE', order: 3 },
      { title: 'Secretary', tier: 'EXECUTIVE', order: 4 },
      { title: 'Treasurer', tier: 'EXECUTIVE', order: 5 },
      { title: 'Auditor', tier: 'EXECUTIVE', order: 6 },
    ];
    for (const pos of defaults) {
      await db.query(
        `INSERT INTO rso_positions (rso_id, position_title, tier, is_custom, sort_order)
         VALUES ($1, $2, $3, FALSE, $4)
         ON CONFLICT (rso_id, position_title) DO NOTHING`,
        [rso_id, pos.title, pos.tier, pos.order]
      );
    }
    return res.json({ success: true, message: 'Default executive board seeded.' });
  } catch (error) {
    console.error('[Seed Positions Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to seed positions.' });
  }
});

// ============================================================
// ADVISER MANAGEMENT & REMOVAL / RSO DELETION
// ============================================================

/**
 * DELETE /api/rso/:rso_id/advisor
 * Admin unassigns the faculty adviser (End Term / Offboarding).
 */
router.delete('/:rso_id/advisor', async (req, res) => {
  const { rso_id } = req.params;
  try {
    const rsoCheck = await db.query('SELECT advisor_id FROM rso_entities WHERE id = $1', [rso_id]);
    if (rsoCheck.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'RSO not found.' });
    }
    const advisorId = rsoCheck.rows[0].advisor_id;

    await db.query('UPDATE rso_entities SET advisor_id = NULL WHERE id = $1', [rso_id]);
    if (advisorId) {
      await db.query(`DELETE FROM rso_memberships WHERE rso_id = $1 AND user_id = $2 AND position = 'Adviser'`, [rso_id, advisorId]);
    }
    return res.json({ success: true, message: 'Faculty adviser unassigned successfully. RSO entity preserved.' });
  } catch (error) {
    console.error('[Unassign Advisor Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to unassign advisor.' });
  }
});

/**
 * DELETE /api/rso/:rso_id
 * Admin deletes/archives an RSO entity.
 */
router.delete('/:rso_id', async (req, res) => {
  const { rso_id } = req.params;
  try {
    const check = await db.query('SELECT name FROM rso_entities WHERE id = $1', [rso_id]);
    if (check.rowCount === 0) return res.status(404).json({ success: false, message: 'RSO not found.' });
    const name = check.rows[0].name;
    await db.query('DELETE FROM rso_entities WHERE id = $1', [rso_id]);
    return res.json({ success: true, message: `RSO "${name}" has been permanently removed.` });
  } catch (error) {
    console.error('[Delete RSO Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete RSO.' });
  }
});

/**
 * GET /api/rso/faculty-list
 * Returns list of authorized teachers with their college departments for adviser selection
 */
router.get('/faculty-list', async (req, res) => {
  try {
    const facultyRes = await db.query(
      `SELECT t.id, t.user_id, t.full_name, t.department, t.employee_id, u.email
       FROM teachers t
       JOIN users u ON t.user_id = u.id
       ORDER BY t.full_name ASC`
    );
    return res.json({ success: true, faculty: facultyRes.rows });
  } catch (err) {
    console.error('[Get RSO Faculty List Error]:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve faculty list.' });
  }
});

/**
 * POST /api/rso/events/:event_id/sign-seal
 * Adviser taps card or authorizes digital seal for event attendance verification
 */
router.post('/events/:event_id/sign-seal', async (req, res) => {
  const { event_id } = req.params;
  const { card_uid, user_id } = req.body;

  try {
    let resolvedUserId = user_id;
    if (card_uid) {
      const cardResolved = await resolveCardUser(card_uid);
      if (cardResolved) resolvedUserId = cardResolved.userId;
    }

    if (!resolvedUserId) {
      return res.status(400).json({ success: false, message: 'Adviser card tap or user_id required to seal event.' });
    }

    const tCheck = await db.query('SELECT id, full_name, department FROM teachers WHERE user_id = $1', [resolvedUserId]);
    if (tCheck.rowCount === 0) {
      return res.status(403).json({ success: false, message: 'Action denied. Only faculty members can digitally seal RSO event attendance.' });
    }

    const teacher = tCheck.rows[0];

    const sealRes = await db.query(
      `UPDATE rso_events 
       SET adviser_user_id = $1, adviser_signed_at = NOW(), is_verified = TRUE 
       WHERE id = $2 
       RETURNING id, name, adviser_signed_at, is_verified`,
      [resolvedUserId, event_id]
    );

    if (sealRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    return res.json({
      success: true,
      message: `Event attendance officially sealed and verified by ${teacher.full_name} (${teacher.department}).`,
      event: sealRes.rows[0],
      adviser: teacher
    });
  } catch (err) {
    console.error('[Sign Seal Event Error]:', err);
    return res.status(500).json({ success: false, message: 'Failed to apply adviser digital seal.' });
  }
});

/**
 * GET /api/rso/events/:event_id/turnout
 * Returns detailed turnout list including student program, year level, and section
 */
router.get('/events/:event_id/turnout', async (req, res) => {
  const { event_id } = req.params;
  try {
    const eventRes = await db.query('SELECT * FROM rso_events WHERE id = $1', [event_id]);
    if (eventRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const attendeesRes = await db.query(
      `SELECT ea.id AS attendance_id, ea.tapped_at, ea.tapped_out, ea.status,
              s.id AS student_uuid, s.student_id AS student_number, s.full_name, s.program, s.year_level,
              COALESCE(ce.section, 'Section N/A') AS section,
              u.email
       FROM rso_event_attendance ea
       JOIN users u ON ea.user_id = u.id
       LEFT JOIN students s ON s.user_id = u.id
       LEFT JOIN (
         SELECT ce.student_id, c.section FROM course_enrollments ce JOIN courses c ON ce.course_id = c.id LIMIT 1
       ) ce ON s.id = ce.student_id
       WHERE ea.event_id = $1
       ORDER BY ea.tapped_at DESC`,
      [event_id]
    );

    return res.json({
      success: true,
      event: eventRes.rows[0],
      total_turnout: attendeesRes.rowCount,
      attendees: attendeesRes.rows
    });
  } catch (err) {
    console.error('[Get Event Turnout Error]:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve event turnout.' });
  }
});

/**
 * GET /api/rso/events/:event_id/roster
 * Option A: Returns the full expected roster for the event based on target department & year level,
 * with real-time tap attendance status (COMPLETED, INCOMPLETE, ABSENT).
 */
router.get('/events/:event_id/roster', async (req, res) => {
  const { event_id } = req.params;
  try {
    const eventRes = await db.query('SELECT * FROM rso_events WHERE id = $1', [event_id]);
    if (eventRes.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }
    const event = eventRes.rows[0];

    const rosterRes = await db.query(
      `SELECT s.id AS student_uuid, s.student_id AS student_number, s.full_name, s.program, s.year_level,
              COALESCE((SELECT c.section FROM course_enrollments ce JOIN courses c ON ce.course_id = c.id WHERE ce.student_id = s.id LIMIT 1), 'General') AS section,
              u.email,
              ea.tapped_at, ea.tapped_out,
              CASE
                WHEN ea.tapped_at IS NOT NULL AND ea.tapped_out IS NOT NULL THEN 'COMPLETED'
                WHEN ea.tapped_at IS NOT NULL AND ea.tapped_out IS NULL THEN 'INCOMPLETE'
                ELSE 'ABSENT'
              END AS attendance_status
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

    return res.json({
      success: true,
      event: {
        id: event.id,
        name: event.name,
        target_department: event.target_department || 'All Departments',
        target_year_level: event.target_year_level || 'All Year Levels',
      },
      expected_count: rosterRes.rowCount,
      attended_count: rosterRes.rows.filter(r => r.attendance_status !== 'ABSENT').length,
      roster: rosterRes.rows
    });
  } catch (error) {
    console.error('[Get Event Roster Error]:', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve event roster.' });
  }
});

module.exports = router;
