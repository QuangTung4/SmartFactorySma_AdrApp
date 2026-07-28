import { getPool, sql } from "./db.js";

let tableReady = false;
let tableFailed = false;

export async function ensureReadStateTable() {
  if (tableReady || tableFailed) return tableReady;
  try {
    const pool = await getPool();
    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'ConversationReadState')
      BEGIN
        CREATE TABLE dbo.ConversationReadState (
          UserId INT NOT NULL,
          ConversationId BIGINT NOT NULL,
          LastReadMessageId BIGINT NULL,
          LastReadAt DATETIME NOT NULL CONSTRAINT DF_ConversationReadState_LastReadAt DEFAULT (GETDATE()),
          CONSTRAINT PK_ConversationReadState PRIMARY KEY (UserId, ConversationId)
        );
      END
    `);
    tableReady = true;
    return true;
  } catch (err) {
    tableFailed = true;
    console.warn("[chat-read] ensure table:", err.message);
    return false;
  }
}

/**
 * Mark conversation as read up to latest message.
 * Pass conversationId directly, or incidentId to resolve the room.
 * @param {number} userId
 * @param {{ conversationId?: number, incidentId?: number }} opts
 */
export async function markConversationRead(userId, opts = {}) {
  const ok = await ensureReadStateTable();
  if (!ok) return { ok: false, reason: "no_table" };

  const pool = await getPool();
  let conversationId = Number(opts.conversationId || 0) || null;
  if (!conversationId && opts.incidentId) {
    const conv = await pool
      .request()
      .input("incidentId", sql.BigInt, opts.incidentId)
      .query(
        `SELECT ConversationId FROM dbo.Conversations WHERE IncidentId = @incidentId`,
      );
    conversationId = conv.recordset[0]?.ConversationId ?? null;
  }
  if (!conversationId) return { ok: false, reason: "no_conversation" };

  const last = await pool
    .request()
    .input("conversationId", sql.BigInt, conversationId)
    .query(
      `SELECT TOP 1 MessageId FROM dbo.Messages
       WHERE ConversationId = @conversationId
       ORDER BY MessageId DESC`,
    );
  const lastId = last.recordset[0]?.MessageId ?? null;

  await pool
    .request()
    .input("userId", sql.Int, userId)
    .input("conversationId", sql.BigInt, conversationId)
    .input("lastId", sql.BigInt, lastId)
    .query(`
      MERGE dbo.ConversationReadState AS t
      USING (SELECT @userId AS UserId, @conversationId AS ConversationId) AS s
      ON t.UserId = s.UserId AND t.ConversationId = s.ConversationId
      WHEN MATCHED THEN UPDATE SET
        LastReadMessageId = @lastId,
        LastReadAt = GETDATE()
      WHEN NOT MATCHED THEN INSERT (UserId, ConversationId, LastReadMessageId, LastReadAt)
        VALUES (@userId, @conversationId, @lastId, GETDATE());
    `);

  return { ok: true, conversationId, lastReadMessageId: lastId };
}

/**
 * Unread counts keyed by ConversationId for a user.
 * Counts messages from others after LastReadMessageId (or all others if never read).
 * @param {number} userId
 * @param {number[]} conversationIds
 * @returns {Promise<Map<number, number>>}
 */
export async function unreadByConversation(userId, conversationIds) {
  const map = new Map();
  if (!userId || !conversationIds?.length) return map;

  const ok = await ensureReadStateTable();
  const ids = conversationIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);
  if (!ids.length) return map;

  const pool = await getPool();
  const idList = ids.join(",");

  if (!ok) {
    // Fallback: every message from another user counts as unread
    const r = await pool.request().input("userId", sql.Int, userId).query(`
      SELECT m.ConversationId AS conversationId, COUNT(*) AS unreadCount
      FROM dbo.Messages m
      WHERE m.ConversationId IN (${idList})
        AND m.SenderId <> @userId
        AND ISNULL(m.MessageType, 'text') IN ('text', 'image')
      GROUP BY m.ConversationId
    `);
    for (const row of r.recordset) {
      map.set(Number(row.conversationId), Number(row.unreadCount) || 0);
    }
    return map;
  }

  const r = await pool.request().input("userId", sql.Int, userId).query(`
    SELECT m.ConversationId AS conversationId, COUNT(*) AS unreadCount
    FROM dbo.Messages m
    LEFT JOIN dbo.ConversationReadState rs
      ON rs.ConversationId = m.ConversationId AND rs.UserId = @userId
    WHERE m.ConversationId IN (${idList})
      AND m.SenderId <> @userId
      AND ISNULL(m.MessageType, 'text') IN ('text', 'image')
      AND (rs.LastReadMessageId IS NULL OR m.MessageId > rs.LastReadMessageId)
    GROUP BY m.ConversationId
  `);
  for (const row of r.recordset) {
    map.set(Number(row.conversationId), Number(row.unreadCount) || 0);
  }
  return map;
}
