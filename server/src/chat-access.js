/**
 * Chat access: conversation list scope + participant / canChat checks.
 */
import { getPool, sql } from "./db.js";
import { canChat, normalizeUserType, USER_TYPES } from "./roles.js";

/**
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} userId
 */
export async function loadUser(pool, userId) {
  const r = await pool
    .request()
    .input("userId", sql.Int, userId)
    .query(
      `SELECT UserId, Username, UserType, IsActive FROM dbo.Users WHERE UserId = @userId`,
    );
  const u = r.recordset[0];
  if (!u || !u.IsActive) return null;
  return {
    userId: u.UserId,
    username: u.Username,
    userType: normalizeUserType(u.UserType),
  };
}

/**
 * SQL AND-fragments for incident conversation visibility (alias c/ti/dc/m).
 * Manager: worker-pass + assigned zone. CEO: all incident kinds.
 * @param {string} userType
 * @returns {string}
 */
export function incidentConversationScopeSql(userType) {
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.MANAGER) {
    return `(
      ISNULL(dc.CheckPass, 'worker') = 'worker'
      AND EXISTS (
        SELECT 1 FROM dbo.UserZoneAssignments uza
        WHERE uza.UserId = @userId AND uza.ZoneId = m.ZoneId
      )
    )`;
  }
  if (t === USER_TYPES.CEO) {
    return `(1 = 1)`;
  }
  return `(1 = 0)`;
}

/**
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} conversationId
 * @param {number} userId
 */
export async function isParticipant(pool, conversationId, userId) {
  const r = await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .input("userId", sql.Int, userId)
    .query(
      `SELECT TOP 1 1 AS ok FROM dbo.ConversationParticipants
       WHERE ConversationId = @conversationId AND UserId = @userId`,
    );
  return Boolean(r.recordset[0]);
}

/**
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} conversationId
 * @param {number} userId
 */
export async function ensureParticipant(pool, conversationId, userId) {
  await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .input("userId", sql.Int, userId)
    .query(
      `IF NOT EXISTS (
         SELECT 1 FROM dbo.ConversationParticipants
         WHERE ConversationId = @conversationId AND UserId = @userId
       )
       INSERT INTO dbo.ConversationParticipants (ConversationId, UserId)
       VALUES (@conversationId, @userId)`,
    );
}

/**
 * Peer user types in a conversation (excluding self).
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} conversationId
 * @param {number} excludeUserId
 */
export async function peerTypes(pool, conversationId, excludeUserId) {
  const r = await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .input("userId", sql.Int, excludeUserId)
    .query(
      `SELECT DISTINCT u.UserType
       FROM dbo.ConversationParticipants cp
       INNER JOIN dbo.Users u ON u.UserId = cp.UserId
       WHERE cp.ConversationId = @conversationId AND cp.UserId <> @userId`,
    );
  return r.recordset.map((row) => normalizeUserType(row.UserType));
}

/**
 * Whether sender may write to this conversation.
 * - Already participant → ok if canChat with ≥1 peer (or no peers yet / only self)
 * - Manager may join worker-pass incident in assigned zone
 * - CEO may join checker-pass incident
 * - Direct: only if already participant (created via DM API)
 *
 * @param {import("mssql").ConnectionPool} pool
 * @param {{ userId: number, userType: string }} user
 * @param {number} conversationId
 * @returns {Promise<{ ok: boolean, error?: string, meta?: object }>}
 */
export async function assertCanWriteConversation(pool, user, conversationId) {
  const meta = await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .query(
      `SELECT c.ConversationId, c.ConversationKind, c.IsActive, c.IncidentId,
              ti.IncidentStatus,
              dc.CheckPass,
              m.ZoneId
       FROM dbo.Conversations c
       LEFT JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
       LEFT JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       LEFT JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE c.ConversationId = @conversationId`,
    );
  const row = meta.recordset[0];
  if (!row) return { ok: false, error: "Không tìm thấy phòng chat" };

  const kind = String(row.ConversationKind || "incident").toLowerCase();
  const locked =
    !row.IsActive ||
    (kind === "incident" && row.IncidentStatus === "resolved");
  if (locked) return { ok: false, error: "Phòng chat đã khóa" };

  const already = await isParticipant(pool, conversationId, user.userId);
  if (already) {
    const peers = await peerTypes(pool, conversationId, user.userId);
    if (peers.length && !peers.some((p) => canChat(user.userType, p))) {
      return { ok: false, error: "Không được chat với đối tượng trong phòng này" };
    }
    return { ok: true, meta: row };
  }

  if (kind === "direct") {
    return { ok: false, error: "Bạn không thuộc phòng chat này" };
  }

  const pass = String(row.CheckPass || "worker").toLowerCase();
  if (user.userType === USER_TYPES.MANAGER && pass === "worker" && row.ZoneId != null) {
    const z = await pool
      .request()
      .input("userId", sql.Int, user.userId)
      .input("zoneId", sql.Int, row.ZoneId)
      .query(
        `SELECT TOP 1 1 AS ok FROM dbo.UserZoneAssignments
         WHERE UserId = @userId AND ZoneId = @zoneId`,
      );
    if (!z.recordset[0]) {
      return { ok: false, error: "Ngoài phạm vi bộ phận" };
    }
    await ensureParticipant(pool, conversationId, user.userId);
    return { ok: true, meta: row };
  }

  if (user.userType === USER_TYPES.CEO && pass === "checker") {
    await ensureParticipant(pool, conversationId, user.userId);
    return { ok: true, meta: row };
  }

  return { ok: false, error: "Bạn không thuộc phòng chat này" };
}

/**
 * Participant user ids for socket fanout.
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} conversationId
 */
export async function participantUserIds(pool, conversationId) {
  const r = await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .query(
      `SELECT UserId FROM dbo.ConversationParticipants WHERE ConversationId = @conversationId`,
    );
  return r.recordset.map((row) => Number(row.UserId)).filter((id) => id > 0);
}

export { getPool, sql, canChat, USER_TYPES, normalizeUserType };
