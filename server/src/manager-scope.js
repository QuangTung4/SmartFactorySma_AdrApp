/**
 * Manager / CEO data scope for reports, KPIs, logs (not chat — see chat-access.js).
 * Manager: assigned zones + worker-pass only.
 * CEO: plant-wide (both check passes unless caller filters).
 */
import { sql } from "./db.js";
import { isWebRole, normalizeUserType, USER_TYPES } from "./roles.js";
import { loadUser } from "./chat-access.js";

export { loadUser };

/**
 * @param {import("mssql").ConnectionPool} pool
 * @param {number} userId
 * @returns {Promise<{ userId: number, username: string, userType: string } | null>}
 */
export async function requireWebViewer(pool, userId) {
  const user = await loadUser(pool, userId);
  if (!user || !isWebRole(user.userType)) return null;
  return user;
}

/**
 * SQL AND fragment for DailyChecks + Machines joins (WHERE / AND).
 * Expects @userId bound when userType is manager.
 * @param {string} userType
 * @param {{ dc?: string, m?: string }} aliases
 */
export function dailyCheckScopeSql(userType, aliases = {}) {
  const dc = aliases.dc || "dc";
  const m = aliases.m || "m";
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.MANAGER) {
    return `
      AND ISNULL(${dc}.CheckPass, 'worker') = 'worker'
      AND EXISTS (
        SELECT 1 FROM dbo.UserZoneAssignments uza
        WHERE uza.UserId = @userId AND uza.ZoneId = ${m}.ZoneId
      )`;
  }
  if (t === USER_TYPES.CEO) {
    return ``;
  }
  return ` AND 1 = 0`;
}

/**
 * Extra AND on DailyChecks join (CheckPass only) — use with machineScopeSql for LEFT JOIN reports.
 * @param {string} userType
 * @param {string} dcAlias
 */
export function dailyCheckPassJoinSql(userType, dcAlias = "dc") {
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.MANAGER) {
    return ` AND ISNULL(${dcAlias}.CheckPass, 'worker') = 'worker'`;
  }
  return ``;
}

/**
 * SQL AND fragment for Machines-only denominator.
 * @param {string} userType
 * @param {string} mAlias
 */
export function machineScopeSql(userType, mAlias = "m") {
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.MANAGER) {
    return `
      AND EXISTS (
        SELECT 1 FROM dbo.UserZoneAssignments uza
        WHERE uza.UserId = @userId AND uza.ZoneId = ${mAlias}.ZoneId
      )`;
  }
  if (t === USER_TYPES.CEO) return ``;
  return ` AND 1 = 0`;
}

/**
 * Whether manager/CEO may resolve this incident.
 * M = worker-pass + assigned zone; CEO = checker-pass only.
 */
export async function assertCanResolveIncident(pool, user, incidentId) {
  const r = await pool
    .request()
    .input("incidentId", sql.BigInt, incidentId)
    .query(
      `SELECT ti.IncidentId, ti.IncidentStatus, dc.CheckPass, m.ZoneId, dc.MachineId, c.ConversationId
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       LEFT JOIN dbo.Conversations c ON c.IncidentId = ti.IncidentId
       WHERE ti.IncidentId = @incidentId`,
    );
  const row = r.recordset[0];
  if (!row) return { ok: false, error: "Không tìm thấy sự cố" };
  if (row.IncidentStatus === "resolved") {
    return { ok: false, error: "Sự cố đã resolved" };
  }
  const pass = String(row.CheckPass || "worker").toLowerCase();
  if (user.userType === USER_TYPES.MANAGER) {
    if (pass !== "worker") {
      return { ok: false, error: "Manager chỉ resolve sự cố công nhân" };
    }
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
    return { ok: true, meta: row };
  }
  if (user.userType === USER_TYPES.CEO) {
    if (pass !== "checker") {
      return { ok: false, error: "CEO chỉ resolve sự cố checker (worker do manager xử lý)" };
    }
    return { ok: true, meta: row };
  }
  return { ok: false, error: "Không có quyền resolve" };
}

/**
 * Can web user read incident messages (same visibility as list).
 */
export async function assertCanReadIncident(pool, user, incidentId) {
  const r = await pool
    .request()
    .input("incidentId", sql.BigInt, incidentId)
    .query(
      `SELECT dc.CheckPass, m.ZoneId
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE ti.IncidentId = @incidentId`,
    );
  const row = r.recordset[0];
  if (!row) return { ok: false, error: "Không tìm thấy sự cố" };
  const pass = String(row.CheckPass || "worker").toLowerCase();
  if (user.userType === USER_TYPES.MANAGER) {
    if (pass !== "worker") {
      return { ok: false, error: "Manager không xem sự cố checker" };
    }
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
    return { ok: true };
  }
  if (user.userType === USER_TYPES.CEO) {
    return { ok: true };
  }
  return { ok: false, error: "Không có quyền xem" };
}

export { USER_TYPES, normalizeUserType, isWebRole };
