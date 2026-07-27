/**
 * OS push helpers (FCM Android + Web Push).
 * Configure via env; missing keys → log-only (no throw).
 *
 * FCM_SERVER_KEY — legacy FCM HTTP API key
 * VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT — web-push
 */

import { getPool, sql } from "./db.js";

let webPush = null;
let webPushReady = false;

async function loadWebPush() {
  if (webPushReady) return webPush;
  webPushReady = true;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return null;
  try {
    const mod = await import("web-push");
    webPush = mod.default || mod;
    webPush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:admin@smartfactory.local",
      pub,
      priv,
    );
    return webPush;
  } catch (err) {
    console.warn("[push] web-push not available:", err.message);
    return null;
  }
}

export function getVapidPublicKey() {
  return process.env.VAPID_PUBLIC_KEY || null;
}

export async function ensurePushTokensTable() {
  const pool = await getPool();
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM sys.tables WHERE name = 'DevicePushTokens')
    BEGIN
      CREATE TABLE dbo.DevicePushTokens (
        TokenId BIGINT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        UserId INT NOT NULL,
        Platform VARCHAR(20) NOT NULL,
        Token NVARCHAR(512) NOT NULL,
        Endpoint NVARCHAR(MAX) NULL,
        P256dh NVARCHAR(255) NULL,
        Auth NVARCHAR(255) NULL,
        UpdatedAt DATETIME NOT NULL CONSTRAINT DF_DevicePushTokens_UpdatedAt DEFAULT (GETDATE()),
        CONSTRAINT UQ_DevicePushTokens_Token UNIQUE (Token)
      );
      CREATE INDEX IX_DevicePushTokens_UserId ON dbo.DevicePushTokens (UserId);
    END
  `);
}

/**
 * @param {{
 *   userId: number,
 *   platform: 'android'|'web',
 *   token: string,
 *   endpoint?: string|null,
 *   p256dh?: string|null,
 *   auth?: string|null,
 * }} row
 */
export async function upsertPushToken(row) {
  await ensurePushTokensTable();
  const pool = await getPool();
  await pool
    .request()
    .input("userId", sql.Int, row.userId)
    .input("platform", sql.VarChar(20), row.platform)
    .input("token", sql.NVarChar(512), row.token)
    .input("endpoint", sql.NVarChar(sql.MAX), row.endpoint || null)
    .input("p256dh", sql.NVarChar(255), row.p256dh || null)
    .input("auth", sql.NVarChar(255), row.auth || null)
    .query(`
      MERGE dbo.DevicePushTokens AS t
      USING (SELECT @token AS Token) AS s
      ON t.Token = s.Token
      WHEN MATCHED THEN UPDATE SET
        UserId = @userId,
        Platform = @platform,
        Endpoint = @endpoint,
        P256dh = @p256dh,
        Auth = @auth,
        UpdatedAt = GETDATE()
      WHEN NOT MATCHED THEN INSERT (UserId, Platform, Token, Endpoint, P256dh, Auth)
        VALUES (@userId, @platform, @token, @endpoint, @p256dh, @auth);
    `);
}

/**
 * @param {{
 *   userIds: number[],
 *   title: string,
 *   body: string,
 *   data?: Record<string, string>,
 *   excludeUserId?: number|null,
 * }} opts
 */
export async function sendChatPush(opts) {
  const userIds = (opts.userIds || []).filter(
    (id) => id != null && id !== opts.excludeUserId,
  );
  if (!userIds.length) return { sent: 0 };

  await ensurePushTokensTable();
  const pool = await getPool();
  const r = await pool
    .request()
    .query(
      `SELECT UserId, Platform, Token, Endpoint, P256dh, Auth
       FROM dbo.DevicePushTokens
       WHERE UserId IN (${userIds.map((id) => Number(id)).join(",")})`,
    );

  let sent = 0;
  for (const row of r.recordset) {
    try {
      if (row.Platform === "android") {
        const ok = await sendFcm(row.Token, opts.title, opts.body, opts.data || {});
        if (ok) sent += 1;
      } else if (row.Platform === "web") {
        const ok = await sendWebPush(row, opts.title, opts.body, opts.data || {});
        if (ok) sent += 1;
      }
    } catch (err) {
      console.warn("[push] send failed:", err.message);
    }
  }
  if (!r.recordset.length) {
    console.log(
      `[push] no tokens for users ${userIds.join(",")}: ${opts.title} — ${opts.body}`,
    );
  }
  return { sent };
}

async function sendFcm(token, title, body, data) {
  const key = process.env.FCM_SERVER_KEY;
  if (!key) {
    console.log(`[push:fcm:skip] ${title}: ${body}`);
    return false;
  }
  const res = await fetch("https://fcm.googleapis.com/fcm/send", {
    method: "POST",
    headers: {
      Authorization: `key=${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      to: token,
      priority: "high",
      notification: { title, body, sound: "default" },
      data: Object.fromEntries(
        Object.entries(data).map(([k, v]) => [k, String(v)]),
      ),
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    console.warn("[push:fcm]", res.status, t);
    return false;
  }
  return true;
}

async function sendWebPush(row, title, body, data) {
  const wp = await loadWebPush();
  if (!wp || !row.Endpoint || !row.P256dh || !row.Auth) {
    console.log(`[push:web:skip] ${title}: ${body}`);
    return false;
  }
  await wp.sendNotification(
    {
      endpoint: row.Endpoint,
      keys: { p256dh: row.P256dh, auth: row.Auth },
    },
    JSON.stringify({ title, body, data }),
  );
  return true;
}

/**
 * Resolve chat recipients for an incident from participants + check pass rules.
 * Checker incidents: CEO (+ checker). Worker incidents: participants / zone managers (not auto-all CEO).
 * @param {number} incidentId
 */
export async function recipientsForIncident(incidentId) {
  const pool = await getPool();
  const r = await pool
    .request()
    .input("incidentId", sql.BigInt, incidentId)
    .query(`
      DECLARE @pass varchar(20) = (
        SELECT TOP 1 dc.CheckPass
        FROM dbo.TaskIncidents ti
        INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
        WHERE ti.IncidentId = @incidentId
      );

      SELECT DISTINCT u.UserId, u.UserType
      FROM dbo.Users u
      WHERE u.IsActive = 1
        AND u.UserId IN (
          SELECT cp.UserId
          FROM dbo.Conversations c
          INNER JOIN dbo.ConversationParticipants cp ON cp.ConversationId = c.ConversationId
          WHERE c.IncidentId = @incidentId
          UNION
          SELECT dc.EmployeeId
          FROM dbo.TaskIncidents ti
          INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
          WHERE ti.IncidentId = @incidentId AND dc.EmployeeId IS NOT NULL
          UNION
          -- Worker pass: zone managers for the machine
          SELECT uza.UserId
          FROM dbo.TaskIncidents ti
          INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
          INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
          INNER JOIN dbo.UserZoneAssignments uza ON uza.ZoneId = m.ZoneId
          INNER JOIN dbo.Users mgr ON mgr.UserId = uza.UserId AND mgr.UserType = 'manager' AND mgr.IsActive = 1
          WHERE ti.IncidentId = @incidentId AND ISNULL(@pass, 'worker') = 'worker'
          UNION
          -- Checker pass: CEOs only
          SELECT ceo.UserId FROM dbo.Users ceo
          WHERE ceo.UserType = 'ceo' AND ceo.IsActive = 1 AND ISNULL(@pass, 'worker') = 'checker'
        )
    `);
  return r.recordset.map((row) => ({
    userId: row.UserId,
    userType: row.UserType,
  }));
}
