import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import http from "http";
import bcrypt from "bcryptjs";
import multer from "multer";
import { getPool, healthCheck, sql } from "./db.js";
import {
  attachChatSocket,
  emitMessageNew,
  emitIncidentResolved,
} from "./chat-socket.js";
import {
  ensurePushTokensTable,
  getVapidPublicKey,
  recipientsForIncident,
  sendChatPush,
  upsertPushToken,
} from "./push-notify.js";
import {
  ensureReadStateTable,
  markConversationRead,
  unreadByConversation,
} from "./chat-read.js";
import {
  checkPassForRole,
  isAndroidRole,
  isWebRole,
  normalizeUserType,
  permissionTier,
  USER_TYPES,
  canChat,
} from "./roles.js";
import {
  assertCanWriteConversation,
  ensureParticipant,
  incidentConversationScopeSql,
  isParticipant,
  loadUser,
  participantUserIds,
  peerTypes,
} from "./chat-access.js";
import {
  assertCanReadIncident,
  assertCanResolveIncident,
  dailyCheckPassJoinSql,
  dailyCheckScopeSql,
  machineScopeSql,
  requireWebViewer,
} from "./manager-scope.js";
import {
  absoluteReportPath,
  ensureReportDocumentsTable,
  findPrimaryCeoUserId,
  getOwnedDocument,
  insertReportDocument,
  listReportDocuments,
  reportsUploadDir,
} from "./report-documents.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const app = express();
const httpServer = http.createServer(app);
const PORT = Number(process.env.PORT || 3001);

const uploadsRoot = path.join(__dirname, "..", "uploads");
const chatUploadsDir = path.join(uploadsRoot, "chat");
fs.mkdirSync(chatUploadsDir, { recursive: true });
fs.mkdirSync(reportsUploadDir, { recursive: true });

const reportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      /pdf$/i.test(file.mimetype || "") ||
      /\.pdf$/i.test(file.originalname || "");
    cb(ok ? null : new Error("Chỉ chấp nhận PDF"), ok);
  },
});

const chatUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, chatUploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase() || ".jpg";
      const safe = [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? ext : ".jpg";
      cb(null, `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${safe}`);
    },
  }),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /^image\/(jpeg|png|webp)$/i.test(file.mimetype || "");
    cb(ok ? null : new Error("Chỉ chấp nhận JPEG/PNG/WebP"), ok);
  },
});

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(uploadsRoot));

app.post("/api/chat/upload", (req, res) => {
  chatUpload.single("image")(req, res, (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || "Upload thất bại" });
    }
    if (!req.file) {
      return res.status(400).json({ error: "Thiếu file image" });
    }
    const url = `/uploads/chat/${req.file.filename}`;
    res.status(201).json({ url, mediaUrl: url });
  });
});

function timeToHm(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const h = String(value.getUTCHours()).padStart(2, "0");
    const m = String(value.getUTCMinutes()).padStart(2, "0");
    return `${h}:${m}`;
  }
  const s = String(value);
  return s.slice(0, 5);
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function pickShift(shifts) {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const day = shifts.find((s) => s.ShiftCode === "DAY");
  const night = shifts.find((s) => s.ShiftCode === "NIGHT");
  // Day window roughly 06:00–17:59
  if (minutes >= 6 * 60 && minutes < 18 * 60) return day || shifts[0];
  return night || shifts[0];
}

function inSubmitWindow(shift) {
  if (String(process.env.DEV_FORCE_OPEN_FORM || "").toLowerCase() === "true") {
    return true;
  }
  if (!shift) return false;
  const open = timeToHm(shift.FormOpenTime);
  const deadline = timeToHm(shift.FormDeadlineTime);
  if (!open || !deadline) return true;
  const [oh, om] = open.split(":").map(Number);
  const [dh, dm] = deadline.split(":").map(Number);
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const openMins = oh * 60 + om;
  const deadMins = dh * 60 + dm;
  if (openMins <= deadMins) return mins >= openMins && mins <= deadMins;
  // overnight window
  return mins >= openMins || mins <= deadMins;
}

/** True when current time is past FormDeadlineTime for the shift (form locked after deadline). */
function isPastDeadline(shift) {
  if (String(process.env.DEV_FORCE_OPEN_FORM || "").toLowerCase() === "true") {
    return false;
  }
  if (!shift) return false;
  const open = timeToHm(shift.FormOpenTime);
  const deadline = timeToHm(shift.FormDeadlineTime);
  if (!deadline) return false;
  const [dh, dm] = deadline.split(":").map(Number);
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const deadMins = dh * 60 + dm;
  if (!open) return mins > deadMins;
  const [oh, om] = open.split(":").map(Number);
  const openMins = oh * 60 + om;
  if (openMins <= deadMins) {
    // same-day window: past deadline after deadMins
    return mins > deadMins;
  }
  // overnight: past deadline when past deadMins and before open
  return mins > deadMins && mins < openMins;
}

/**
 * Insert MISSING DailyChecks for machines with no check today for this shift.
 * Idempotent. Returns number of rows inserted.
 */
async function finalizeShiftMissing(pool, shift, date) {
  const result = await pool
    .request()
    .input("date", sql.Date, date)
    .input("shiftId", sql.Int, shift.ShiftId)
    .query(
      `INSERT INTO dbo.DailyChecks
         (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, SubmittedAt)
       SELECT @date, @shiftId, m.MachineId, NULL, NULL, 'MISSING', GETDATE()
       FROM dbo.Machines m
       WHERE NOT EXISTS (
         SELECT 1 FROM dbo.DailyChecks dc
         WHERE dc.MachineId = m.MachineId
           AND dc.CheckDate = @date
       )`,
    );
  return result.rowsAffected?.[0] || 0;
}

async function runDeadlineFinalizeJob() {
  try {
    const pool = await getPool();
    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    const shift = pickShift(shifts.recordset);
    if (!shift || !isPastDeadline(shift)) return;
    const inserted = await finalizeShiftMissing(pool, shift, todayIso());
    if (inserted > 0) {
      console.log(
        `[deadline-flush] Inserted ${inserted} MISSING checks for shift ${shift.ShiftCode}`,
      );
    }
  } catch (err) {
    console.error("[deadline-flush]", err.message);
  }
}

app.get("/api/health", async (_req, res) => {
  try {
    const h = await healthCheck();
    res.json({ ok: true, ...h });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const username = String(req.body?.username || "").trim();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      return res.status(400).json({ error: "Thiếu username hoặc mật khẩu" });
    }

    const pool = await getPool();
    const result = await pool
      .request()
      .input("username", sql.NVarChar(50), username)
      .query(
        `SELECT TOP 1 u.UserId, u.Username, u.PasswordHash, u.UserType, u.IsActive
         FROM dbo.Users u
         WHERE u.Username = @username`,
      );

    const row = result.recordset[0];
    if (!row || row.IsActive === false || row.IsActive === 0) {
      return res.status(401).json({ error: "Sai username hoặc mật khẩu" });
    }

    const hash = row.PasswordHash || "";
    let ok = false;
    if (hash.startsWith("$2")) {
      ok = await bcrypt.compare(password, hash);
    } else {
      ok = hash === password;
    }
    if (!ok) return res.status(401).json({ error: "Sai username hoặc mật khẩu" });

    const zonesRs = await pool
      .request()
      .input("userId", sql.Int, row.UserId)
      .query(
        `SELECT z.ZoneId AS id, z.ZoneCode AS code, z.ZoneName AS name
         FROM dbo.UserZoneAssignments a
         INNER JOIN dbo.Zones z ON z.ZoneId = a.ZoneId
         WHERE a.UserId = @userId
         ORDER BY z.ZoneId`,
      );
    const machinesRs = await pool
      .request()
      .input("userId", sql.Int, row.UserId)
      .query(
        `SELECT m.MachineId AS id, m.MachineCode AS code
         FROM dbo.UserMachineAssignments a
         INNER JOIN dbo.Machines m ON m.MachineId = a.MachineId
         WHERE a.UserId = @userId
         ORDER BY m.MachineCode`,
      );

    const assignedZones = zonesRs.recordset;
    const firstZone = assignedZones[0] || null;
    const userType = normalizeUserType(row.UserType);

    res.json({
      userId: row.UserId,
      username: row.Username,
      userType,
      permissionTier: permissionTier(userType),
      zoneId: firstZone?.id ?? null,
      zoneCode: firstZone?.code ?? null,
      zoneName: firstZone?.name ?? null,
      assignedZones,
      assignedMachines: machinesRs.recordset,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/zones", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    const pool = await getPool();
    const request = pool.request();
    let query;
    if (userId) {
      request.input("userId", sql.Int, userId);
      const ut = await pool
        .request()
        .input("userId", sql.Int, userId)
        .query(`SELECT UserType FROM dbo.Users WHERE UserId = @userId`);
      const userType = normalizeUserType(ut.recordset[0]?.UserType);
      // Checker + CEO: mọi zone. Worker/Manager: assignment.
      if (userType === USER_TYPES.CHECKER || userType === USER_TYPES.CEO) {
        query = `SELECT ZoneId AS id, ZoneCode AS code, ZoneName AS name
           FROM dbo.Zones
           ORDER BY ZoneId`;
      } else {
        query = `SELECT z.ZoneId AS id, z.ZoneCode AS code, z.ZoneName AS name
           FROM dbo.Zones z
           INNER JOIN dbo.UserZoneAssignments a ON a.ZoneId = z.ZoneId
           WHERE a.UserId = @userId
           ORDER BY z.ZoneId`;
      }
    } else {
      query = `SELECT ZoneId AS id, ZoneCode AS code, ZoneName AS name
         FROM dbo.Zones
         ORDER BY ZoneId`;
    }
    const r = await request.query(query);
    res.json(r.recordset);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/shifts/current", async (_req, res) => {
  try {
    const pool = await getPool();
    const r = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, WorkStartTime, WorkEndTime, FormOpenTime, FormDeadlineTime
       FROM dbo.Shifts`,
    );
    const shift = pickShift(r.recordset);
    if (!shift) return res.status(404).json({ error: "Chưa có ca trong DB" });

    const date = todayIso();
    const canSubmit = inSubmitWindow(shift);
    // Ensure ShiftStatus row exists for today
    await pool
      .request()
      .input("date", sql.Date, date)
      .input("shiftId", sql.Int, shift.ShiftId)
      .input("enabled", sql.Bit, canSubmit ? 1 : 0)
      .query(
        `IF NOT EXISTS (SELECT 1 FROM dbo.ShiftStatus WHERE LogDate = @date AND ShiftId = @shiftId)
           INSERT INTO dbo.ShiftStatus (LogDate, ShiftId, IsFormEnabled)
           VALUES (@date, @shiftId, @enabled)
         ELSE
           UPDATE dbo.ShiftStatus
           SET IsFormEnabled = @enabled,
               LockedAt = CASE WHEN @enabled = 0 THEN ISNULL(LockedAt, GETDATE()) ELSE NULL END
           WHERE LogDate = @date AND ShiftId = @shiftId`,
      );

    res.json({
      shiftId: shift.ShiftId,
      shiftCode: shift.ShiftCode,
      shiftLabel: shift.ShiftName,
      sessionDate: date,
      formOpenTime: timeToHm(shift.FormOpenTime),
      formDeadlineTime: timeToHm(shift.FormDeadlineTime),
      canSubmit,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/zones/:zoneId/machines", async (req, res) => {
  try {
    const zoneId = Number(req.params.zoneId);
    const date = String(req.query.date || todayIso());
    const userId = Number(req.query.userId || 0);
    const checkPass = String(req.query.checkPass || "worker").trim() || "worker";
    const pool = await getPool();
    const request = pool
      .request()
      .input("zoneId", sql.Int, zoneId)
      .input("date", sql.Date, date)
      .input("checkPass", sql.VarChar(20), checkPass);

    let whereExtra = "";
    let userType = null;
    if (userId) {
      request.input("userId", sql.Int, userId);
      const ut = await pool
        .request()
        .input("userId", sql.Int, userId)
        .query(`SELECT UserType FROM dbo.Users WHERE UserId = @userId`);
      userType = normalizeUserType(ut.recordset[0]?.UserType);
      if (userType === USER_TYPES.WORKER) {
        whereExtra = ` AND EXISTS (
          SELECT 1 FROM dbo.UserMachineAssignments uma
          WHERE uma.MachineId = m.MachineId AND uma.UserId = @userId
        )`;
      }
    }

    const pass = userType === USER_TYPES.CHECKER ? "checker" : checkPass;

    const r = await request
      .input("pass", sql.VarChar(20), pass)
      .query(
      `SELECT m.MachineId AS id,
              m.MachineCode AS code,
              m.MachineName AS name,
              m.ZoneId AS zoneId,
              z.ZoneCode AS zoneCode,
              z.ZoneName AS location,
              m.CurrentStatus AS machineStatus,
              dc.CheckStatus AS checkStatus,
              dc.CheckedBy AS checkedBy,
              dc.SubmittedAt AS submittedAt,
              dc.CheckPass AS checkPass,
              dcw.CheckStatus AS workerCheckStatus,
              dcc.CheckStatus AS checkerCheckStatus
       FROM dbo.Machines m
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       LEFT JOIN dbo.DailyChecks dc
         ON dc.MachineId = m.MachineId AND dc.CheckDate = @date AND dc.CheckPass = @pass
       LEFT JOIN dbo.DailyChecks dcw
         ON dcw.MachineId = m.MachineId AND dcw.CheckDate = @date AND dcw.CheckPass = 'worker'
       LEFT JOIN dbo.DailyChecks dcc
         ON dcc.MachineId = m.MachineId AND dcc.CheckDate = @date AND dcc.CheckPass = 'checker'
       WHERE m.ZoneId = @zoneId${whereExtra}
       ORDER BY m.MachineCode`,
    );

    const machines = r.recordset.map((row) => {
      let workStatus = "todo";
      if (row.checkStatus === "OK" || row.checkStatus === "NG") workStatus = "submitted";
      else if (row.checkStatus === "MISSING") workStatus = "missed";
      return {
        id: String(row.id),
        code: row.code,
        name: row.name,
        zoneId: row.zoneId,
        zoneCode: row.zoneCode,
        location: row.location,
        machineStatus: row.machineStatus,
        workStatus,
        checkStatus: row.checkStatus,
        checkPass: row.checkPass || pass,
        workerCheckStatus: row.workerCheckStatus || null,
        checkerCheckStatus: row.checkerCheckStatus || null,
        checkedBy: row.checkedBy,
        lastCheck: row.submittedAt
          ? new Date(row.submittedAt).toISOString().slice(11, 16)
          : null,
      };
    });

    res.json(machines);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/checks", async (req, res) => {
  try {
    const {
      machineId,
      shiftId,
      userId,
      checkedBy,
      status, // OK | NG
      errorDescription,
      incidentImageUrl,
    } = req.body || {};

    if (!machineId || !shiftId || !checkedBy || !status) {
      return res.status(400).json({ error: "Thiếu machineId / shiftId / checkedBy / status" });
    }
    if (status !== "OK" && status !== "NG") {
      return res.status(400).json({ error: "status phải là OK hoặc NG" });
    }
    if (status === "NG" && !String(errorDescription || "").trim()) {
      return res.status(400).json({ error: "NG cần errorDescription" });
    }

    const pool = await getPool();
    const date = todayIso();

    let userType = null;
    if (userId) {
      const userTypeRs = await pool
        .request()
        .input("userId", sql.Int, userId)
        .query(`SELECT UserType FROM dbo.Users WHERE UserId = @userId`);
      userType = normalizeUserType(userTypeRs.recordset[0]?.UserType);
    }

    const checkPass =
      String(req.body?.checkPass || "").trim() || checkPassForRole(userType) || "worker";
    if (checkPass !== "worker" && checkPass !== "checker") {
      return res.status(400).json({ error: "checkPass phải là worker hoặc checker" });
    }
    if (userType === USER_TYPES.WORKER && checkPass !== "worker") {
      return res.status(403).json({ error: "Công nhân chỉ nộp phiếu lần 1 (worker)" });
    }
    if (userType === USER_TYPES.CHECKER && checkPass !== "checker") {
      return res.status(403).json({ error: "Bộ phận check chỉ nộp phiếu lần 2 (checker)" });
    }
    if (userType && !isAndroidRole(userType)) {
      return res.status(403).json({ error: "Chỉ worker/checker được nộp DailyCheck từ tablet" });
    }

    // Worker: chỉ máy trong phạm vi gán. Checker: mọi máy.
    if (userId && userType === USER_TYPES.WORKER) {
      const scope = await pool
        .request()
        .input("userId", sql.Int, userId)
        .input("machineId", sql.Int, machineId)
        .query(
          `SELECT 1 AS ok
           FROM dbo.UserMachineAssignments
           WHERE UserId = @userId AND MachineId = @machineId`,
        );
      if (!scope.recordset.length) {
        return res.status(403).json({ error: "Máy không thuộc phạm vi công nhân này" });
      }
    }

    // shift window gate
    const shiftRes = await pool
      .request()
      .input("shiftId", sql.Int, shiftId)
      .query(
        `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime
         FROM dbo.Shifts WHERE ShiftId = @shiftId`,
      );
    const shift = shiftRes.recordset[0];
    if (!shift) return res.status(400).json({ error: "Shift không tồn tại" });
    if (!inSubmitWindow(shift)) {
      return res.status(403).json({ error: "Ngoài cửa sổ gửi — form đã khóa" });
    }

    const existing = await pool
      .request()
      .input("machineId", sql.Int, machineId)
      .input("date", sql.Date, date)
      .input("checkPass", sql.VarChar(20), checkPass)
      .query(
        `SELECT CheckId, CheckStatus, CheckPass FROM dbo.DailyChecks
         WHERE MachineId = @machineId AND CheckDate = @date AND CheckPass = @checkPass`,
      );
    if (existing.recordset.length) {
      return res.status(409).json({
        error: "Thiết bị đã có DailyCheck hôm nay cho lần kiểm này",
        checkId: existing.recordset[0].CheckId,
        checkStatus: existing.recordset[0].CheckStatus,
        checkPass: existing.recordset[0].CheckPass,
      });
    }

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const reqTx = new sql.Request(tx);
      const inserted = await reqTx
        .input("date", sql.Date, date)
        .input("shiftId", sql.Int, shiftId)
        .input("machineId", sql.Int, machineId)
        .input("employeeId", sql.Int, userId || null)
        .input("checkedBy", sql.NVarChar(100), String(checkedBy).trim())
        .input("status", sql.VarChar(10), status)
        .input("checkPass", sql.VarChar(20), checkPass)
        .query(
          `INSERT INTO dbo.DailyChecks
             (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, CheckPass, SubmittedAt)
           OUTPUT INSERTED.CheckId
           VALUES (@date, @shiftId, @machineId, @employeeId, @checkedBy, @status, @checkPass, GETDATE())`,
        );
      const checkId = inserted.recordset[0].CheckId;

      let incidentId = null;
      if (status === "NG") {
        const img = String(incidentImageUrl || "local://pending").slice(0, 500);
        const inc = await new sql.Request(tx)
          .input("checkId", sql.BigInt, checkId)
          .input("desc", sql.NVarChar(sql.MAX), String(errorDescription).trim())
          .input("img", sql.VarChar(500), img)
          .query(
            `INSERT INTO dbo.TaskIncidents
               (CheckId, ErrorDescription, IncidentImageUrl, IncidentStatus)
             OUTPUT INSERTED.IncidentId
             VALUES (@checkId, @desc, @img, 'pending')`,
          );
        incidentId = inc.recordset[0].IncidentId;

        await new sql.Request(tx)
          .input("machineId", sql.Int, machineId)
          .query(
            `UPDATE dbo.Machines SET CurrentStatus = 'error' WHERE MachineId = @machineId`,
          );

        // create conversation for incident
        const conv = await new sql.Request(tx)
          .input("incidentId", sql.BigInt, incidentId)
          .query(
            `INSERT INTO dbo.Conversations (IncidentId, IsActive, ConversationKind)
             OUTPUT INSERTED.ConversationId
             VALUES (@incidentId, 1, 'incident')`,
          );
        const conversationId = conv.recordset[0].ConversationId;
        if (userId) {
          await new sql.Request(tx)
            .input("conversationId", sql.BigInt, conversationId)
            .input("userId", sql.Int, userId)
            .query(
              `INSERT INTO dbo.ConversationParticipants (ConversationId, UserId)
               VALUES (@conversationId, @userId)`,
            );
        }

        // Chat matrix: worker NG → zone managers; checker NG → CEO only
        if (checkPass === "checker") {
          const ceoRows = await new sql.Request(tx).query(
            `SELECT UserId FROM dbo.Users
             WHERE IsActive = 1 AND LOWER(UserType) IN ('ceo', 'admin')`,
          );
          for (const row of ceoRows.recordset) {
            await new sql.Request(tx)
              .input("conversationId", sql.BigInt, conversationId)
              .input("userId", sql.Int, row.UserId)
              .query(
                `IF NOT EXISTS (
                   SELECT 1 FROM dbo.ConversationParticipants
                   WHERE ConversationId = @conversationId AND UserId = @userId
                 )
                 INSERT INTO dbo.ConversationParticipants (ConversationId, UserId)
                 VALUES (@conversationId, @userId)`,
              );
          }
        } else {
          const mgrRows = await new sql.Request(tx)
            .input("machineId", sql.Int, machineId)
            .query(
              `SELECT DISTINCT u.UserId
               FROM dbo.Users u
               INNER JOIN dbo.UserZoneAssignments uza ON uza.UserId = u.UserId
               INNER JOIN dbo.Machines m ON m.ZoneId = uza.ZoneId
               WHERE u.UserType = 'manager' AND u.IsActive = 1 AND m.MachineId = @machineId`,
            );
          for (const row of mgrRows.recordset) {
            await new sql.Request(tx)
              .input("conversationId", sql.BigInt, conversationId)
              .input("userId", sql.Int, row.UserId)
              .query(
                `IF NOT EXISTS (
                   SELECT 1 FROM dbo.ConversationParticipants
                   WHERE ConversationId = @conversationId AND UserId = @userId
                 )
                 INSERT INTO dbo.ConversationParticipants (ConversationId, UserId)
                 VALUES (@conversationId, @userId)`,
              );
          }
        }
      } else {
        await new sql.Request(tx)
          .input("machineId", sql.Int, machineId)
          .query(
            `UPDATE dbo.Machines SET CurrentStatus = 'normal' WHERE MachineId = @machineId`,
          );
      }

      await tx.commit();
      res.status(201).json({ checkId, incidentId, status, checkDate: date, checkPass });
    } catch (e) {
      await tx.rollback();
      throw e;
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Tablet chat — cùng Conversations/Messages với Web Manager.
 * Lọc theo zone (máy thuộc bộ phận) hoặc userId (participant).
 */
app.get("/api/tablet/incidents", async (req, res) => {
  try {
    const zoneId = Number(req.query.zoneId || 0);
    const userId = Number(req.query.userId || 0);
    if (!zoneId && !userId) {
      return res.status(400).json({ error: "Cần zoneId hoặc userId" });
    }

    const pool = await getPool();
    const request = pool.request();
    const filters = [];
    if (userId) {
      request.input("userId", sql.Int, userId);
      // Luôn giữ phòng user tham gia / đã nộp (mọi zone) — DM gắn sau; không mất khi đổi bộ phận
      const ownOrAssigned = `(
         dc.EmployeeId = @userId
         OR EXISTS (
           SELECT 1 FROM dbo.ConversationParticipants cp
           WHERE cp.ConversationId = c.ConversationId AND cp.UserId = @userId
         )
         OR EXISTS (
           SELECT 1 FROM dbo.UserMachineAssignments uma
           WHERE uma.UserId = @userId AND uma.MachineId = m.MachineId
         )
       )`;
      if (zoneId) {
        request.input("zoneId", sql.Int, zoneId);
        // own threads mọi zone + máy được gán trong zone đang xem
        filters.push(`(
          dc.EmployeeId = @userId
          OR EXISTS (
            SELECT 1 FROM dbo.ConversationParticipants cp
            WHERE cp.ConversationId = c.ConversationId AND cp.UserId = @userId
          )
          OR (
            m.ZoneId = @zoneId
            AND EXISTS (
              SELECT 1 FROM dbo.UserMachineAssignments uma
              WHERE uma.UserId = @userId AND uma.MachineId = m.MachineId
            )
          )
        )`);
      } else {
        filters.push(ownOrAssigned);
      }
    } else if (zoneId) {
      request.input("zoneId", sql.Int, zoneId);
      filters.push("m.ZoneId = @zoneId");
    }

    const r = await request.query(
      `SELECT ti.IncidentId AS incidentId,
              c.ConversationId AS conversationId,
              c.IsActive AS isActive,
              ti.IncidentStatus AS incidentStatus,
              ti.ErrorDescription AS reason,
              ti.IncidentImageUrl AS imageUrl,
              m.MachineId AS machineId,
              m.MachineCode AS deviceCode,
              m.MachineName AS deviceName,
              z.ZoneId AS zoneId,
              z.ZoneCode AS zoneCode,
              z.ZoneName AS zoneName,
              dc.CheckedBy AS checkedBy,
              dc.CheckDate AS sessionDate,
              dc.SubmittedAt AS checkedAt,
              s.ShiftCode AS shiftCode,
              s.ShiftName AS shiftLabel,
              lastMsg.MessageText AS lastMessage,
              lastMsg.CreatedAt AS lastMessageAt,
              ISNULL(msgCount.Cnt, 0) AS messageCount,
              CASE
                WHEN ti.IncidentStatus <> 'resolved'
                     AND (c.IsActive = 1 OR c.IsActive IS NULL) THEN 1
                ELSE 0
              END AS isOpen,
              ISNULL(lastMsg.CreatedAt, dc.SubmittedAt) AS lastActivityAt
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       INNER JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
       LEFT JOIN dbo.Conversations c ON c.IncidentId = ti.IncidentId
       OUTER APPLY (
         SELECT TOP 1 msg.MessageText, msg.CreatedAt
         FROM dbo.Messages msg
         WHERE msg.ConversationId = c.ConversationId
         ORDER BY msg.CreatedAt DESC, msg.MessageId DESC
       ) lastMsg
       OUTER APPLY (
         SELECT COUNT(*) AS Cnt FROM dbo.Messages msg2
         WHERE msg2.ConversationId = c.ConversationId
       ) msgCount
       WHERE ${filters.join(" AND ")}
       ORDER BY
         CASE
           WHEN ti.IncidentStatus <> 'resolved'
                AND (c.IsActive = 1 OR c.IsActive IS NULL) THEN 0
           ELSE 1
         END,
         ISNULL(lastMsg.CreatedAt, dc.SubmittedAt) DESC`,
    );

    res.json(
      await (async () => {
        const rows = r.recordset.map((row) => {
          const isActive = !!(row.isActive === true || row.isActive === 1);
          const isOpen = row.isOpen === 1 || row.isOpen === true;
          return {
            incidentId: String(row.incidentId),
            conversationId: row.conversationId ? String(row.conversationId) : null,
            conversationKind: "incident",
            peerUserType: null,
            isActive,
            isOpen,
            chatLocked:
              row.incidentStatus === "resolved" || !isActive,
            incidentStatus: row.incidentStatus,
            reason: row.reason,
            imageUrl: row.imageUrl || null,
            machineId: String(row.machineId),
            deviceCode: row.deviceCode,
            deviceName: row.deviceName,
            zoneId: row.zoneId,
            zoneCode: row.zoneCode,
            zoneName: row.zoneName,
            checkedBy: row.checkedBy,
            sessionDate: row.sessionDate
              ? new Date(row.sessionDate).toISOString().slice(0, 10)
              : null,
            checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
            shiftCode: row.shiftCode,
            shiftLabel: row.shiftLabel,
            lastMessage: row.lastMessage || null,
            lastMessageAt: row.lastMessageAt
              ? new Date(row.lastMessageAt).toISOString()
              : null,
            lastActivityAt: row.lastActivityAt
              ? new Date(row.lastActivityAt).toISOString()
              : null,
            messageCount: row.messageCount || 0,
            unreadCount: 0,
          };
        });

        const readerId = Number(req.query.userId || 0);
        if (readerId) {
          // Direct DM (Checker↔CEO / …) — hiện trong bubble tablet cùng list sự cố
          const dm = await pool
            .request()
            .input("userId", sql.Int, readerId)
            .query(
              `SELECT
                  c.ConversationId AS conversationId,
                  c.IsActive AS isActive,
                  peer.Username AS peerUsername,
                  peer.UserType AS peerUserType,
                  lastMsg.MessageText AS lastMessage,
                  lastMsg.CreatedAt AS lastMessageAt,
                  ISNULL(msgCount.Cnt, 0) AS messageCount,
                  ISNULL(lastMsg.CreatedAt, GETDATE()) AS lastActivityAt
               FROM dbo.Conversations c
               INNER JOIN dbo.ConversationParticipants me
                 ON me.ConversationId = c.ConversationId AND me.UserId = @userId
               OUTER APPLY (
                 SELECT TOP 1 u.Username, u.UserType
                 FROM dbo.ConversationParticipants cp
                 INNER JOIN dbo.Users u ON u.UserId = cp.UserId
                 WHERE cp.ConversationId = c.ConversationId AND cp.UserId <> @userId
                 ORDER BY cp.ParticipationId
               ) peer
               OUTER APPLY (
                 SELECT TOP 1 msg.MessageText, msg.CreatedAt
                 FROM dbo.Messages msg
                 WHERE msg.ConversationId = c.ConversationId
                 ORDER BY msg.CreatedAt DESC, msg.MessageId DESC
               ) lastMsg
               OUTER APPLY (
                 SELECT COUNT(*) AS Cnt FROM dbo.Messages msg2
                 WHERE msg2.ConversationId = c.ConversationId
               ) msgCount
               WHERE c.ConversationKind = 'direct'`,
            );
          for (const d of dm.recordset) {
            const isActive = !!(d.isActive === true || d.isActive === 1);
            const peerName = d.peerUsername || "CEO";
            const peerType = normalizeUserType(d.peerUserType || "ceo");
            rows.push({
              incidentId: `c-${d.conversationId}`,
              conversationId: String(d.conversationId),
              conversationKind: "direct",
              peerUserType: peerType,
              isActive,
              isOpen: isActive,
              chatLocked: !isActive,
              incidentStatus: isActive ? "open" : "closed",
              reason: peerType === "ceo" ? "Chat với CEO" : `Chat với ${peerName}`,
              imageUrl: null,
              machineId: "",
              deviceCode: peerName,
              deviceName: peerName,
              zoneId: null,
              zoneCode: null,
              zoneName: null,
              checkedBy: null,
              sessionDate: null,
              checkedAt: null,
              shiftCode: null,
              shiftLabel: null,
              lastMessage: d.lastMessage || null,
              lastMessageAt: d.lastMessageAt
                ? new Date(d.lastMessageAt).toISOString()
                : null,
              lastActivityAt: d.lastActivityAt
                ? new Date(d.lastActivityAt).toISOString()
                : null,
              messageCount: d.messageCount || 0,
              unreadCount: 0,
            });
          }

          const convIds = rows
            .map((x) => x.conversationId)
            .filter(Boolean)
            .map(Number);
          const unreadMap = await unreadByConversation(readerId, convIds);
          for (const row of rows) {
            const cid = row.conversationId ? Number(row.conversationId) : 0;
            row.unreadCount = unreadMap.get(cid) || 0;
          }

          rows.sort((a, b) => {
            const ao = a.isOpen ? 0 : 1;
            const bo = b.isOpen ? 0 : 1;
            if (ao !== bo) return ao - bo;
            const at = a.lastActivityAt || "";
            const bt = b.lastActivityAt || "";
            return bt.localeCompare(at);
          });
        }
        return rows;
      })(),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Tin nhắn cùng thread với Web Manager */
app.get("/api/tablet/incidents/:id/messages", async (req, res) => {
  try {
    const rawId = String(req.params.id || "");
    // Direct DM encoded as c-{conversationId}
    if (rawId.startsWith("c-")) {
      const conversationId = Number(rawId.slice(2));
      if (!conversationId) return res.status(400).json({ error: "conversationId không hợp lệ" });
      req.params.id = String(conversationId);
      return tabletConversationMessagesGet(req, res);
    }
    const incidentId = Number(req.params.id);
    const pool = await getPool();
    const r = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT m.MessageId AS id,
                m.MessageText AS text,
                m.MessageType AS messageType,
                m.MediaUrl AS mediaUrl,
                m.SourceLang AS sourceLang,
                m.CreatedAt AS createdAt,
                u.UserId AS senderId,
                u.Username AS senderName,
                u.UserType AS sender
         FROM dbo.Messages m
         INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
         INNER JOIN dbo.Users u ON u.UserId = m.SenderId
         WHERE c.IncidentId = @incidentId
         ORDER BY m.CreatedAt ASC, m.MessageId ASC`,
      );

    const ids = r.recordset.map((row) => row.id);
    /** @type {Record<string, Partial<Record<'vi'|'en'|'ko', string>>>} */
    const trMap = {};
    if (ids.length) {
      const tr = await pool.request().query(
        `SELECT MessageId, TargetLang, TranslatedText
         FROM dbo.MessageTranslations
         WHERE MessageId IN (${ids.map((id) => Number(id)).join(",")})`,
      );
      for (const t of tr.recordset) {
        const key = String(t.MessageId);
        if (!trMap[key]) trMap[key] = {};
        trMap[key][t.TargetLang] = t.TranslatedText;
      }
    }

    res.json(
      r.recordset.map((row) => ({
        id: String(row.id),
        text: row.text,
        messageType: row.messageType || "text",
        mediaUrl: row.mediaUrl || null,
        sourceLang: row.sourceLang || null,
        sender: row.messageType === "system" ? "system" : row.sender,
        senderName: row.senderName,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
        translations: trMap[String(row.id)] || {},
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

async function tabletConversationMessagesGet(req, res) {
  try {
    const conversationId = Number(req.params.id);
    const userId = Number(req.query.userId || 0);
    if (!conversationId) return res.status(400).json({ error: "conversationId không hợp lệ" });
    const pool = await getPool();
    if (userId) {
      const part = await isParticipant(pool, conversationId, userId);
      if (!part) return res.status(403).json({ error: "Bạn không thuộc phòng chat này" });
    }
    const r = await pool
      .request()
      .input("conversationId", sql.BigInt, conversationId)
      .query(
        `SELECT m.MessageId AS id,
                m.MessageText AS text,
                m.MessageType AS messageType,
                m.MediaUrl AS mediaUrl,
                m.SourceLang AS sourceLang,
                m.CreatedAt AS createdAt,
                u.UserId AS senderId,
                u.Username AS senderName,
                u.UserType AS sender
         FROM dbo.Messages m
         INNER JOIN dbo.Users u ON u.UserId = m.SenderId
         WHERE m.ConversationId = @conversationId
         ORDER BY m.CreatedAt ASC, m.MessageId ASC`,
      );
    const ids = r.recordset.map((row) => row.id);
    /** @type {Record<string, Partial<Record<'vi'|'en'|'ko', string>>>} */
    const trMap = {};
    if (ids.length) {
      const tr = await pool.request().query(
        `SELECT MessageId, TargetLang, TranslatedText
         FROM dbo.MessageTranslations
         WHERE MessageId IN (${ids.map((id) => Number(id)).join(",")})`,
      );
      for (const t of tr.recordset) {
        const key = String(t.MessageId);
        if (!trMap[key]) trMap[key] = {};
        trMap[key][t.TargetLang] = t.TranslatedText;
      }
    }
    res.json(
      r.recordset.map((row) => ({
        id: String(row.id),
        text: row.text,
        messageType: row.messageType || "text",
        mediaUrl: row.mediaUrl || null,
        sourceLang: row.sourceLang || null,
        sender: row.messageType === "system" ? "system" : normalizeUserType(row.sender),
        senderName: row.senderName,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
        translations: trMap[String(row.id)] || {},
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}

app.get("/api/tablet/conversations/:id/messages", tabletConversationMessagesGet);

app.post("/api/tablet/incidents/:id/messages", async (req, res) => {
  try {
    const rawId = String(req.params.id || "");
    if (rawId.startsWith("c-")) {
      const conversationId = Number(rawId.slice(2));
      if (!conversationId) return res.status(400).json({ error: "conversationId không hợp lệ" });
      req.params.id = String(conversationId);
      return tabletConversationMessagesPost(req, res);
    }
    const incidentId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();
    const senderUserId = Number(req.body?.userId || 0);
    if (!senderUserId) {
      return res.status(400).json({ error: "Tablet phải gửi kèm userId" });
    }

    const pool = await getPool();
    const user = await pool
      .request()
      .input("userId", sql.Int, senderUserId)
      .query(
        `SELECT UserId, Username, UserType, IsActive FROM dbo.Users WHERE UserId = @userId`,
      );
    const u = user.recordset[0];
    if (!u || !u.IsActive) return res.status(401).json({ error: "User không hợp lệ" });
    if (u.UserType !== "worker" && u.UserType !== "checker" && u.UserType !== "tablet") {
      return res.status(403).json({ error: "Chỉ tài khoản worker/checker được gửi qua API này" });
    }

    const messageType = String(req.body?.messageType || "text").toLowerCase();
    const mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).slice(0, 500) : null;
    if (messageType === "image" && !mediaUrl) {
      return res.status(400).json({ error: "Tin ảnh cần mediaUrl" });
    }
    if (messageType !== "text" && messageType !== "image") {
      return res.status(400).json({ error: "messageType phải là text hoặc image" });
    }
    if (messageType === "text" && !text) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn" });
    }

    const conv = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT c.ConversationId, c.IsActive, ti.IncidentStatus
         FROM dbo.Conversations c
         INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
         WHERE c.IncidentId = @incidentId`,
      );
    const row = conv.recordset[0];
    if (!row) return res.status(404).json({ error: "Không có phòng chat cho sự cố" });
    if (!row.IsActive || row.IncidentStatus === "resolved") {
      return res.status(403).json({ error: "Phòng chat đã khóa" });
    }

    const shopUser = {
      userId: senderUserId,
      userType: normalizeUserType(u.UserType),
      username: u.Username,
    };
    const already = await isParticipant(pool, row.ConversationId, senderUserId);
    if (!already) {
      // Only allow if they were the check employee or already should be participant
      const emp = await pool
        .request()
        .input("incidentId", sql.BigInt, incidentId)
        .input("userId", sql.Int, senderUserId)
        .query(
          `SELECT TOP 1 1 AS ok
           FROM dbo.TaskIncidents ti
           INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
           WHERE ti.IncidentId = @incidentId AND dc.EmployeeId = @userId`,
        );
      if (!emp.recordset[0]) {
        return res.status(403).json({ error: "Bạn không thuộc phòng chat này" });
      }
      await ensureParticipant(pool, row.ConversationId, senderUserId);
    } else {
      const peers = await peerTypes(pool, row.ConversationId, senderUserId);
      if (peers.length && !peers.some((p) => canChat(shopUser.userType, p))) {
        return res.status(403).json({ error: "Không được chat với đối tượng trong phòng này" });
      }
    }

    const sourceLang = resolveSourceLang(req.body?.sourceLang, text || "vi");
    const inserted = await pool
      .request()
      .input("conversationId", sql.BigInt, row.ConversationId)
      .input("userId", sql.Int, senderUserId)
      .input("text", sql.NVarChar(sql.MAX), text || (messageType === "image" ? "[image]" : ""))
      .input("messageType", sql.VarChar(20), messageType)
      .input("mediaUrl", sql.NVarChar(500), mediaUrl)
      .input("sourceLang", sql.VarChar(5), sourceLang)
      .query(
        `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, MediaUrl, SourceLang, CreatedAt)
         OUTPUT INSERTED.MessageId, INSERTED.CreatedAt, INSERTED.SourceLang, INSERTED.MediaUrl, INSERTED.MessageType
         VALUES (@conversationId, @userId, @text, @messageType, @mediaUrl, @sourceLang, GETDATE())`,
      );

    const msg = inserted.recordset[0];
    // Mark processing when tablet/admin starts chatting
    await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `UPDATE dbo.TaskIncidents
         SET IncidentStatus = 'processing'
         WHERE IncidentId = @incidentId AND IncidentStatus = 'pending'`,
      );

    const meta = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT m.ZoneId AS zoneId, c.ConversationId AS conversationId
         FROM dbo.Conversations c
         INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
         INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
         INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
         WHERE c.IncidentId = @incidentId`,
      );
    const zoneId = meta.recordset[0]?.zoneId;
    const participants = await participantUserIds(pool, row.ConversationId);
    const messagePayload = {
      id: String(msg.MessageId),
      text: text || (messageType === "image" ? "[image]" : ""),
      sourceLang: msg.SourceLang || sourceLang,
      sender: normalizeUserType(u.UserType) === "checker" ? "checker" : "worker",
      senderName: u.Username,
      messageType,
      mediaUrl: msg.MediaUrl || mediaUrl,
      createdAt: new Date(msg.CreatedAt).toISOString(),
      translations: {},
    };
    emitMessageNew({
      incidentId,
      conversationId: row.ConversationId,
      zoneId,
      message: messagePayload,
      participantUserIds: participants,
      preview: {
        lastMessage: messageType === "image" ? "[ảnh]" : text,
        lastMessageAt: messagePayload.createdAt,
        lastActivityAt: messagePayload.createdAt,
        sender: messagePayload.sender,
        senderName: u.Username,
      },
    });
    void (async () => {
      try {
        await sendChatPush({
          userIds: participants.length
            ? participants
            : (await recipientsForIncident(incidentId)).map((r) => r.userId),
          excludeUserId: senderUserId,
          title: `Chat · ${u.Username}`,
          body: (messageType === "image" ? "[ảnh]" : text).slice(0, 120),
          data: {
            type: "chat",
            incidentId: String(incidentId),
          },
        });
      } catch (e) {
        console.warn("[push]", e.message);
      }
    })();

    res.status(201).json(messagePayload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

async function tabletConversationMessagesPost(req, res) {
  try {
    const conversationId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();
    const senderUserId = Number(req.body?.userId || 0);
    if (!conversationId) return res.status(400).json({ error: "conversationId không hợp lệ" });
    if (!senderUserId) return res.status(400).json({ error: "Tablet phải gửi kèm userId" });

    const pool = await getPool();
    const user = await loadUser(pool, senderUserId);
    if (!user) return res.status(401).json({ error: "User không hợp lệ" });
    if (
      user.userType !== USER_TYPES.WORKER &&
      user.userType !== USER_TYPES.CHECKER
    ) {
      return res.status(403).json({ error: "Chỉ worker/checker gửi qua API này" });
    }

    const gate = await assertCanWriteConversation(pool, user, conversationId);
    if (!gate.ok) return res.status(403).json({ error: gate.error });

    const messageType = String(req.body?.messageType || "text").toLowerCase();
    const mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).slice(0, 500) : null;
    if (messageType === "image" && !mediaUrl) {
      return res.status(400).json({ error: "Tin ảnh cần mediaUrl" });
    }
    if (messageType !== "text" && messageType !== "image") {
      return res.status(400).json({ error: "messageType phải là text hoặc image" });
    }
    if (messageType === "text" && !text) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn" });
    }

    const displayText = text || (messageType === "image" ? "[image]" : "");
    const sourceLang = resolveSourceLang(req.body?.sourceLang, displayText);
    const inserted = await pool
      .request()
      .input("conversationId", sql.BigInt, conversationId)
      .input("userId", sql.Int, senderUserId)
      .input("text", sql.NVarChar(sql.MAX), displayText)
      .input("messageType", sql.VarChar(20), messageType)
      .input("mediaUrl", sql.NVarChar(500), mediaUrl)
      .input("sourceLang", sql.VarChar(5), sourceLang)
      .query(
        `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, MediaUrl, SourceLang, CreatedAt)
         OUTPUT INSERTED.MessageId, INSERTED.CreatedAt, INSERTED.SourceLang, INSERTED.MediaUrl, INSERTED.MessageType
         VALUES (@conversationId, @userId, @text, @messageType, @mediaUrl, @sourceLang, GETDATE())`,
      );
    const msg = inserted.recordset[0];
    const participants = await participantUserIds(pool, conversationId);
    const messagePayload = {
      id: String(msg.MessageId),
      text: displayText,
      sourceLang: msg.SourceLang || sourceLang,
      sender: user.userType,
      senderName: user.username,
      messageType,
      mediaUrl: msg.MediaUrl || mediaUrl,
      createdAt: new Date(msg.CreatedAt).toISOString(),
      translations: {},
    };
    emitMessageNew({
      incidentId: null,
      conversationId,
      zoneId: null,
      message: messagePayload,
      participantUserIds: participants,
      preview: {
        lastMessage: messageType === "image" ? "[ảnh]" : displayText,
        lastMessageAt: messagePayload.createdAt,
        lastActivityAt: messagePayload.createdAt,
        sender: messagePayload.sender,
        senderName: user.username,
      },
    });
    void (async () => {
      try {
        await sendChatPush({
          userIds: participants,
          excludeUserId: senderUserId,
          title: `Chat · ${user.username}`,
          body: (messageType === "image" ? "[ảnh]" : displayText).slice(0, 120),
          data: {
            type: "chat",
            conversationId: String(conversationId),
            incidentId: `c-${conversationId}`,
          },
        });
      } catch (e) {
        console.warn("[push]", e.message);
      }
    })();
    res.status(201).json(messagePayload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}

app.post("/api/tablet/conversations/:id/messages", tabletConversationMessagesPost);

/** KPI ca hiện tại — scoped theo userId (M: zone+worker; CEO: plant) */
app.get("/api/manager/kpis", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem KPI" });

    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    const shift = pickShift(shifts.recordset);
    if (!shift) return res.status(404).json({ error: "Chưa có ca trong DB" });

    const date = todayIso();
    const mScope = machineScopeSql(user.userType);
    const dcScope = dailyCheckScopeSql(user.userType);

    const totalReq = pool.request();
    if (user.userType === USER_TYPES.MANAGER) totalReq.input("userId", sql.Int, userId);
    const totalR = await totalReq.query(
      `SELECT COUNT(*) AS total FROM dbo.Machines m WHERE 1 = 1 ${mScope}`,
    );
    const total = totalR.recordset[0].total || 0;

    const countsReq = pool
      .request()
      .input("date", sql.Date, date)
      .input("shiftId", sql.Int, shift.ShiftId);
    if (user.userType === USER_TYPES.MANAGER) countsReq.input("userId", sql.Int, userId);
    const counts = await countsReq.query(
      `SELECT
         SUM(CASE WHEN dc.CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
         SUM(CASE WHEN dc.CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
         SUM(CASE WHEN dc.CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing
       FROM dbo.DailyChecks dc
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE dc.CheckDate = @date AND dc.ShiftId = @shiftId
       ${dcScope}`,
    );

    const ok = counts.recordset[0].ok || 0;
    const ng = counts.recordset[0].ng || 0;
    const missing = counts.recordset[0].missing || 0;
    const checked = ok + ng;
    const pending = Math.max(0, total - ok - ng - missing);
    const compliance = total === 0 ? 0 : Math.round((checked / total) * 1000) / 10;

    res.json({
      sessionDate: date,
      shiftId: shift.ShiftId,
      shift: shift.ShiftCode,
      shiftLabel: shift.ShiftName,
      total,
      ok,
      ng,
      missing,
      pending,
      compliance,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

function parseShiftFilter(raw) {
  const s = String(raw || "")
    .trim()
    .toUpperCase();
  if (s === "DAY" || s === "NIGHT") return s;
  return null;
}

function eachDateIso(from, to) {
  const out = [];
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  let cur = new Date(fy, fm - 1, fd);
  const end = new Date(ty, tm - 1, td);
  while (cur <= end) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, "0");
    const d = String(cur.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/**
 * Báo cáo thiết bị theo 1 ngày (+ optional lọc ca DAY/NIGHT).
 * @param {import('mssql').ConnectionPool} pool
 * @param {object[]} shifts
 * @param {string} date YYYY-MM-DD
 * @param {string|null} shiftCodeFilter DAY|NIGHT|null
 * @param {{ userId: number, userType: string }} viewer
 */
async function buildDayReport(pool, shifts, date, shiftCodeFilter, viewer) {
  const today = todayIso();
  const isToday = date === today;
  const filterShift = shiftCodeFilter
    ? shifts.find((s) => s.ShiftCode === shiftCodeFilter)
    : null;

  const passJoin = dailyCheckPassJoinSql(viewer.userType);
  const mScope = machineScopeSql(viewer.userType);

  const req = pool.request().input("date", sql.Date, date);
  if (viewer.userType === USER_TYPES.MANAGER) {
    req.input("userId", sql.Int, viewer.userId);
  }
  let shiftJoin = `
         LEFT JOIN dbo.DailyChecks dc
           ON dc.MachineId = m.MachineId
          AND dc.CheckDate = @date
          ${passJoin}`;
  if (filterShift) {
    req.input("shiftId", sql.Int, filterShift.ShiftId);
    shiftJoin = `
         LEFT JOIN dbo.DailyChecks dc
           ON dc.MachineId = m.MachineId
          AND dc.CheckDate = @date
          AND dc.ShiftId = @shiftId
          ${passJoin}`;
  }

  const r = await req.query(
    `SELECT
        m.MachineId AS machineId,
        m.MachineCode AS deviceCode,
        m.MachineName AS deviceName,
        m.CurrentStatus AS machineStatus,
        z.ZoneId AS zoneId,
        z.ZoneCode AS zoneCode,
        z.ZoneName AS zoneName,
        dc.CheckId AS checkId,
        dc.CheckStatus AS checkStatus,
        dc.CheckedBy AS checkedBy,
        dc.SubmittedAt AS checkedAt,
        dc.ShiftId AS checkShiftId,
        s.ShiftCode AS checkShiftCode,
        s.ShiftName AS checkShiftLabel,
        s.FormDeadlineTime AS checkDeadline,
        ti.IncidentId AS incidentId,
        ti.IncidentStatus AS incidentStatus,
        ti.ErrorDescription AS reason
     FROM dbo.Machines m
     INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
     ${shiftJoin}
     LEFT JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
     LEFT JOIN dbo.TaskIncidents ti ON ti.CheckId = dc.CheckId
     WHERE 1 = 1 ${mScope}
     ORDER BY
       CASE
         WHEN dc.CheckId IS NULL THEN 0
         WHEN dc.CheckStatus = 'MISSING' THEN 1
         WHEN dc.CheckStatus = 'NG' THEN 2
         ELSE 3
       END,
       z.ZoneCode, m.MachineCode`,
  );

  const liveShift = pickShift(shifts);
  const preferredShift = filterShift || liveShift;
  const canSubmit = isToday && preferredShift ? inSubmitWindow(preferredShift) : false;

  const rows = r.recordset.map((row) => {
    let reportStatus = "unchecked";
    if (!row.checkStatus) {
      // Lọc ca: quá khứ / form đã khóa → coi như thiếu; hôm nay còn mở form → unchecked
      if (shiftCodeFilter) {
        reportStatus = isToday && canSubmit ? "unchecked" : "missing";
      } else {
        reportStatus = "unchecked";
      }
    } else if (row.checkStatus === "MISSING") reportStatus = "missing";
    else if (row.checkStatus === "NG") reportStatus = "ng";
    else if (row.checkStatus === "OK") reportStatus = "ok";

    return {
      machineId: row.machineId,
      deviceCode: row.deviceCode,
      deviceName: row.deviceName,
      machineStatus: row.machineStatus,
      zoneId: row.zoneId,
      zoneCode: row.zoneCode,
      zoneName: row.zoneName,
      checkId: row.checkId ? String(row.checkId) : null,
      checkStatus: row.checkStatus || null,
      reportStatus,
      checkedBy: row.checkedBy || null,
      checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
      incidentId: row.incidentId ? String(row.incidentId) : null,
      incidentStatus: row.incidentStatus || null,
      reason: row.reason ? String(row.reason) : null,
      _shiftId: row.checkShiftId,
      _shiftCode: row.checkShiftCode,
      _shiftLabel: row.checkShiftLabel,
      _deadline: row.checkDeadline,
    };
  });

  const withShift = rows.find((x) => x._shiftId);
  const shiftMeta = filterShift
    ? filterShift
    : withShift
      ? {
          ShiftId: withShift._shiftId,
          ShiftCode: withShift._shiftCode,
          ShiftName: withShift._shiftLabel,
          FormDeadlineTime: withShift._deadline,
        }
      : liveShift;

  const machines = rows.map(
    ({ _shiftId, _shiftCode, _shiftLabel, _deadline, ...rest }) => rest,
  );

  const summary = {
    total: machines.length,
    unchecked: machines.filter((x) => x.reportStatus === "unchecked").length,
    missing: machines.filter((x) => x.reportStatus === "missing").length,
    ng: machines.filter((x) => x.reportStatus === "ng").length,
    ok: machines.filter((x) => x.reportStatus === "ok").length,
    formOpen: canSubmit,
    sessionDate: date,
    shiftId: shiftMeta?.ShiftId || null,
    shiftCode: shiftMeta?.ShiftCode || filterShift?.ShiftCode || null,
    shiftLabel: shiftMeta?.ShiftName || filterShift?.ShiftName || null,
    formDeadlineTime: timeToHm(shiftMeta?.FormDeadlineTime || filterShift?.FormDeadlineTime),
    isToday,
  };

  return { summary, machines };
}

/** Bao cao thiet bi theo ngay (?date=YYYY-MM-DD&shift=DAY|NIGHT&userId=). Mac dinh = hom nay. */
app.get("/api/manager/report-machines", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem báo cáo" });

    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    if (!shifts.recordset.length) {
      return res.status(404).json({ error: "Chưa có ca trong DB" });
    }

    const today = todayIso();
    const dateRaw = String(req.query.date || "").trim().slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : today;
    const shiftCodeFilter = parseShiftFilter(req.query.shift);

    const report = await buildDayReport(
      pool,
      shifts.recordset,
      date,
      shiftCodeFilter,
      user,
    );
    res.json(report);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Báo cáo khoảng ngày (?from=&to=&shift=DAY|NIGHT&userId=) — tổng hợp + từng ngày (pad đủ máy). */
app.get("/api/manager/report-range", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem báo cáo" });

    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    if (!shifts.recordset.length) {
      return res.status(404).json({ error: "Chưa có ca trong DB" });
    }

    const today = todayIso();
    const fromRaw = String(req.query.from || today).trim().slice(0, 10);
    const toRaw = String(req.query.to || today).trim().slice(0, 10);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(fromRaw) ? fromRaw : today;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? toRaw : today;
    if (from > to) {
      return res.status(400).json({ error: "from phải ≤ to" });
    }
    const dates = eachDateIso(from, to);
    if (dates.length > 366) {
      return res.status(400).json({ error: "Khoảng ngày tối đa 366 ngày" });
    }

    const shiftCodeFilter = parseShiftFilter(req.query.shift);
    const filterShift = shiftCodeFilter
      ? shifts.recordset.find((s) => s.ShiftCode === shiftCodeFilter)
      : null;

    const days = [];
    for (const date of dates) {
      days.push(
        await buildDayReport(pool, shifts.recordset, date, shiftCodeFilter, user),
      );
    }

    const byDay = days.map((d) => ({
      date: d.summary.sessionDate,
      ok: d.summary.ok,
      ng: d.summary.ng,
      missing: d.summary.missing,
      unchecked: d.summary.unchecked,
      shiftCode: d.summary.shiftCode,
    }));

    const zoneMap = new Map();
    for (const day of days) {
      for (const m of day.machines) {
        const key = m.zoneCode || String(m.zoneId);
        let z = zoneMap.get(key);
        if (!z) {
          z = {
            zoneCode: m.zoneCode,
            zoneName: m.zoneName,
            ok: 0,
            ng: 0,
            missing: 0,
            unchecked: 0,
            total: 0,
          };
          zoneMap.set(key, z);
        }
        z.total += 1;
        if (m.reportStatus === "ok") z.ok += 1;
        else if (m.reportStatus === "ng") z.ng += 1;
        else if (m.reportStatus === "missing") z.missing += 1;
        else z.unchecked += 1;
      }
    }
    const byZone = [...zoneMap.values()].sort((a, b) =>
      String(a.zoneCode).localeCompare(String(b.zoneCode)),
    );

    let ok = 0;
    let ng = 0;
    let missing = 0;
    let unchecked = 0;
    for (const d of byDay) {
      ok += d.ok;
      ng += d.ng;
      missing += d.missing;
      unchecked += d.unchecked;
    }
    const total = ok + ng + missing + unchecked;
    const checked = ok + ng;
    const compliance = total === 0 ? 0 : Math.round((checked / total) * 1000) / 10;

    res.json({
      summary: {
        from,
        to,
        shift: shiftCodeFilter,
        shiftCode: filterShift?.ShiftCode || shiftCodeFilter,
        shiftLabel: filterShift?.ShiftName || null,
        ok,
        ng,
        missing,
        unchecked,
        total,
        compliance,
        dayCount: days.length,
      },
      byDay,
      byZone,
      days,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Danh sách sự cố NG — ?userId= bắt buộc; ?date=YYYY-MM-DD lọc theo ngày kiểm */
app.get("/api/manager/incidents", async (req, res) => {
  try {
    const pool = await getPool();
    const dateRaw = String(req.query.date || "").trim().slice(0, 10);
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw);
    const userId = Number(req.query.userId || 0);
    if (!userId) {
      return res.status(400).json({ error: "Thiếu userId để lọc sự cố theo phạm vi" });
    }

    const user = await requireWebViewer(pool, userId);
    if (!user) {
      return res.status(403).json({ error: "Chỉ manager/ceo xem danh sách sự cố" });
    }

    const request = pool.request().input("userId", sql.Int, userId);
    const whereParts = [];
    if (hasDate) {
      request.input("date", sql.Date, dateRaw);
      whereParts.push("dc.CheckDate = @date");
    }

    // Manager: only worker-pass incidents in assigned zones. CEO: all.
    if (user.userType === USER_TYPES.MANAGER) {
      whereParts.push("ISNULL(dc.CheckPass, 'worker') = 'worker'");
      whereParts.push(`EXISTS (
        SELECT 1 FROM dbo.UserZoneAssignments uza
        WHERE uza.UserId = @userId AND uza.ZoneId = m.ZoneId
      )`);
    }

    const where = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

    const r = await request.query(
      `SELECT ti.IncidentId AS incidentId,
              dc.CheckId AS checkId,
              m.MachineId AS machineId,
              m.MachineCode AS deviceCode,
              m.MachineName AS deviceName,
              z.ZoneCode AS zoneCode,
              z.ZoneName AS zoneName,
              dc.CheckStatus AS status,
              dc.CheckPass AS checkPass,
              ti.ErrorDescription AS reason,
              ti.IncidentImageUrl AS imageUrl,
              dc.CheckedBy AS checkedBy,
              dc.SubmittedAt AS checkedAt,
              s.ShiftCode AS shift,
              dc.CheckDate AS sessionDate,
              ti.IncidentStatus AS incidentStatus,
              ti.ResolvedAt AS resolvedAt
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       INNER JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
       ${where}
       ORDER BY dc.CheckDate DESC, dc.SubmittedAt DESC`,
    );

    res.json(
      r.recordset.map((row) => ({
        ...row,
        imageUrls: row.imageUrl ? [row.imageUrl] : [],
        checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
        resolvedAt: row.resolvedAt ? new Date(row.resolvedAt).toISOString() : null,
        sessionDate: row.sessionDate
          ? new Date(row.sessionDate).toISOString().slice(0, 10)
          : null,
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Danh sách phòng chat scoped theo userId (bắt buộc cho ACL).
 *  Incident: manager = worker-pass + zone; CEO = all passes.
 *  Direct: chỉ phòng user là participant.
 *  ?userId= — required for filter + unread
 */
app.get("/api/manager/conversations", async (req, res) => {
  try {
    const readerId = Number(req.query.userId || 0);
    if (!readerId) {
      return res.status(400).json({ error: "Thiếu userId để lọc phòng chat" });
    }
    const pool = await getPool();
    const user = await loadUser(pool, readerId);
    if (!user || !isWebRole(user.userType)) {
      return res.status(403).json({ error: "Chỉ manager/ceo xem danh sách này" });
    }

    const scopeSql = incidentConversationScopeSql(user.userType);
    const request = pool.request().input("userId", sql.Int, readerId);
    const r = await request.query(
      `SELECT * FROM (
         SELECT
            c.ConversationId AS conversationId,
            c.ConversationKind AS conversationKind,
            c.IsActive AS isActive,
            ti.IncidentId AS incidentId,
            ti.IncidentStatus AS incidentStatus,
            ti.ErrorDescription AS reason,
            m.MachineCode AS deviceCode,
            m.MachineName AS deviceName,
            z.ZoneCode AS zoneCode,
            z.ZoneName AS zoneName,
            z.ZoneId AS zoneId,
            dc.CheckedBy AS checkedBy,
            dc.CheckPass AS checkPass,
            COALESCE(shop.Username, emp.Username) AS tabletUsername,
            lastMsg.MessageText AS lastMessage,
            lastMsg.CreatedAt AS lastMessageAt,
            ISNULL(msgCount.Cnt, 0) AS messageCount,
            CASE WHEN c.IsActive = 1 AND ti.IncidentStatus <> 'resolved' THEN 1 ELSE 0 END AS isOpen,
            ISNULL(lastMsg.CreatedAt, dc.SubmittedAt) AS lastActivityAt,
            CAST(NULL AS nvarchar(100)) AS peerUsername,
            CAST(NULL AS varchar(20)) AS peerUserType
         FROM dbo.Conversations c
         INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
         INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
         INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
         INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
         OUTER APPLY (
           SELECT TOP 1 u.Username
           FROM dbo.ConversationParticipants cp
           INNER JOIN dbo.Users u ON u.UserId = cp.UserId
           WHERE cp.ConversationId = c.ConversationId
             AND u.UserType IN ('worker','checker','tablet')
           ORDER BY cp.ParticipationId
         ) shop
         OUTER APPLY (
           SELECT TOP 1 u2.Username
           FROM dbo.Users u2
           WHERE u2.UserId = dc.EmployeeId AND u2.IsActive = 1
         ) emp
         OUTER APPLY (
           SELECT TOP 1 msg.MessageText, msg.CreatedAt
           FROM dbo.Messages msg
           WHERE msg.ConversationId = c.ConversationId
           ORDER BY msg.CreatedAt DESC, msg.MessageId DESC
         ) lastMsg
         OUTER APPLY (
           SELECT COUNT(*) AS Cnt FROM dbo.Messages msg2 WHERE msg2.ConversationId = c.ConversationId
         ) msgCount
         WHERE ISNULL(c.ConversationKind, 'incident') = 'incident'
           AND ${scopeSql}

         UNION ALL

         SELECT
            c.ConversationId AS conversationId,
            c.ConversationKind AS conversationKind,
            c.IsActive AS isActive,
            CAST(NULL AS bigint) AS incidentId,
            CAST('open' AS varchar(20)) AS incidentStatus,
            CAST(N'Chat nội bộ' AS nvarchar(200)) AS reason,
            CAST('' AS nvarchar(50)) AS deviceCode,
            CAST('' AS nvarchar(100)) AS deviceName,
            CAST(NULL AS nvarchar(20)) AS zoneCode,
            CAST(NULL AS nvarchar(100)) AS zoneName,
            CAST(NULL AS int) AS zoneId,
            CAST(NULL AS nvarchar(100)) AS checkedBy,
            CAST(NULL AS varchar(20)) AS checkPass,
            peer.Username AS tabletUsername,
            lastMsg.MessageText AS lastMessage,
            lastMsg.CreatedAt AS lastMessageAt,
            ISNULL(msgCount.Cnt, 0) AS messageCount,
            CASE WHEN c.IsActive = 1 THEN 1 ELSE 0 END AS isOpen,
            ISNULL(lastMsg.CreatedAt, GETDATE()) AS lastActivityAt,
            peer.Username AS peerUsername,
            peer.UserType AS peerUserType
         FROM dbo.Conversations c
         INNER JOIN dbo.ConversationParticipants me
           ON me.ConversationId = c.ConversationId AND me.UserId = @userId
         OUTER APPLY (
           SELECT TOP 1 u.Username, u.UserType
           FROM dbo.ConversationParticipants cp
           INNER JOIN dbo.Users u ON u.UserId = cp.UserId
           WHERE cp.ConversationId = c.ConversationId AND cp.UserId <> @userId
           ORDER BY cp.ParticipationId
         ) peer
         OUTER APPLY (
           SELECT TOP 1 msg.MessageText, msg.CreatedAt
           FROM dbo.Messages msg
           WHERE msg.ConversationId = c.ConversationId
           ORDER BY msg.CreatedAt DESC, msg.MessageId DESC
         ) lastMsg
         OUTER APPLY (
           SELECT COUNT(*) AS Cnt FROM dbo.Messages msg2 WHERE msg2.ConversationId = c.ConversationId
         ) msgCount
         WHERE c.ConversationKind = 'direct'
       ) x
       ORDER BY
         CASE WHEN x.isOpen = 1 THEN 0 ELSE 1 END,
         x.lastActivityAt DESC`,
    );

    const rows = r.recordset.map((row) => {
      const kind = String(row.conversationKind || "incident").toLowerCase();
      const isDirect = kind === "direct";
      const tabletUsername = row.tabletUsername || null;
      const isActive = !!(row.isActive === true || row.isActive === 1);
      const isOpen = row.isOpen === 1 || row.isOpen === true;
      const peerName = row.peerUsername || tabletUsername || "chat";
      return {
        conversationId: String(row.conversationId),
        conversationKind: kind,
        incidentId: row.incidentId != null ? String(row.incidentId) : null,
        isActive,
        isOpen,
        incidentStatus: isDirect ? (isActive ? "open" : "closed") : row.incidentStatus,
        reason: row.reason,
        deviceCode: row.deviceCode || "",
        deviceName: row.deviceName || "",
        zoneId: row.zoneId != null ? String(row.zoneId) : null,
        zoneCode: row.zoneCode,
        zoneName: row.zoneName,
        checkedBy: row.checkedBy,
        checkPass: row.checkPass || null,
        tabletUsername,
        peerUsername: row.peerUsername || null,
        peerUserType: row.peerUserType ? normalizeUserType(row.peerUserType) : null,
        displayName: isDirect ? peerName : tabletUsername || "tablet",
        lastMessage: row.lastMessage || null,
        lastMessageAt: row.lastMessageAt
          ? new Date(row.lastMessageAt).toISOString()
          : null,
        lastActivityAt: row.lastActivityAt
          ? new Date(row.lastActivityAt).toISOString()
          : null,
        messageCount: row.messageCount || 0,
        unreadCount: 0,
      };
    });

    const convIds = rows.map((x) => Number(x.conversationId));
    const unreadMap = await unreadByConversation(readerId, convIds);
    for (const row of rows) {
      row.unreadCount = unreadMap.get(Number(row.conversationId)) || 0;
    }

    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Create or get direct conversation for allowed pairs: M↔CEO, C↔CEO */
app.post("/api/chat/direct", async (req, res) => {
  try {
    const userId = Number(req.body?.userId || 0);
    const peerUserId = Number(req.body?.peerUserId || 0);
    if (!userId || !peerUserId) {
      return res.status(400).json({ error: "Thiếu userId hoặc peerUserId" });
    }
    if (userId === peerUserId) {
      return res.status(400).json({ error: "Không thể chat với chính mình" });
    }
    const pool = await getPool();
    const me = await loadUser(pool, userId);
    const peer = await loadUser(pool, peerUserId);
    if (!me || !peer) return res.status(404).json({ error: "User không hợp lệ" });
    if (!canChat(me.userType, peer.userType)) {
      return res.status(403).json({ error: "Hai vai trò này không được chat trực tiếp" });
    }
    // Direct DM: M↔CEO (web) và C↔CEO (tablet checker ↔ web CEO). Không mở W↔M qua DM.
    const allowedDirect =
      (isWebRole(me.userType) && isWebRole(peer.userType)) ||
      (me.userType === USER_TYPES.CHECKER && peer.userType === USER_TYPES.CEO) ||
      (me.userType === USER_TYPES.CEO && peer.userType === USER_TYPES.CHECKER);
    if (!allowedDirect) {
      return res.status(403).json({ error: "Chat trực tiếp chỉ M↔CEO hoặc Checker↔CEO" });
    }

    const existing = await pool
      .request()
      .input("a", sql.Int, userId)
      .input("b", sql.Int, peerUserId)
      .query(
        `SELECT TOP 1 c.ConversationId
         FROM dbo.Conversations c
         WHERE c.ConversationKind = 'direct'
           AND EXISTS (
             SELECT 1 FROM dbo.ConversationParticipants p1
             WHERE p1.ConversationId = c.ConversationId AND p1.UserId = @a
           )
           AND EXISTS (
             SELECT 1 FROM dbo.ConversationParticipants p2
             WHERE p2.ConversationId = c.ConversationId AND p2.UserId = @b
           )
         ORDER BY c.ConversationId DESC`,
      );
    let conversationId = existing.recordset[0]?.ConversationId;
    if (!conversationId) {
      const ins = await pool.request().query(
        `INSERT INTO dbo.Conversations (IncidentId, IsActive, ConversationKind)
         OUTPUT INSERTED.ConversationId
         VALUES (NULL, 1, 'direct')`,
      );
      conversationId = ins.recordset[0].ConversationId;
      await ensureParticipant(pool, conversationId, userId);
      await ensureParticipant(pool, conversationId, peerUserId);
    }

    res.status(201).json({
      conversationId: String(conversationId),
      conversationKind: "direct",
      peerUserId,
      peerUsername: peer.username,
      peerUserType: peer.userType,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** List peers for DM: Manager→CEO; CEO→Manager+Checker; Checker→CEO */
app.get("/api/chat/direct-peers", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const me = await loadUser(pool, userId);
    if (!me) return res.status(401).json({ error: "User không hợp lệ" });

    let allowedPeerTypes = [];
    if (me.userType === USER_TYPES.CEO) {
      allowedPeerTypes = [USER_TYPES.MANAGER, USER_TYPES.CHECKER];
    } else if (me.userType === USER_TYPES.MANAGER) {
      allowedPeerTypes = [USER_TYPES.CEO];
    } else if (me.userType === USER_TYPES.CHECKER) {
      allowedPeerTypes = [USER_TYPES.CEO];
    } else {
      return res.status(403).json({ error: "Vai trò này không dùng chat trực tiếp" });
    }

    const typeList = allowedPeerTypes.map((t) => `'${t}'`).join(",");
    const r = await pool
      .request()
      .input("userId", sql.Int, userId)
      .query(
        `SELECT UserId AS userId, Username AS username, UserType AS userType
         FROM dbo.Users
         WHERE IsActive = 1 AND UserType IN (${typeList}) AND UserId <> @userId
         ORDER BY
           CASE UserType WHEN 'ceo' THEN 0 WHEN 'manager' THEN 1 WHEN 'checker' THEN 2 ELSE 9 END,
           Username`,
      );
    res.json(
      r.recordset.map((row) => ({
        userId: row.userId,
        username: row.username,
        userType: normalizeUserType(row.userType),
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/manager/conversations/:id/messages", async (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await loadUser(pool, userId);
    if (!user) return res.status(401).json({ error: "User không hợp lệ" });

    const gate = await assertCanWriteConversation(pool, user, conversationId);
    // Allow read if participant OR would be allowed to write (join rules)
    const part = await isParticipant(pool, conversationId, userId);
    if (!part && !gate.ok) {
      // CEO may read worker incident threads they can list
      const meta = await pool
        .request()
        .input("conversationId", sql.BigInt, conversationId)
        .query(
          `SELECT c.ConversationKind, dc.CheckPass, m.ZoneId
           FROM dbo.Conversations c
           LEFT JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
           LEFT JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
           LEFT JOIN dbo.Machines m ON m.MachineId = dc.MachineId
           WHERE c.ConversationId = @conversationId`,
        );
      const row = meta.recordset[0];
      if (!row) return res.status(404).json({ error: "Không tìm thấy phòng chat" });
      const kind = String(row.ConversationKind || "incident").toLowerCase();
      let allowed = false;
      if (kind === "incident" && user.userType === USER_TYPES.CEO) allowed = true;
      if (
        kind === "incident" &&
        user.userType === USER_TYPES.MANAGER &&
        String(row.CheckPass || "worker") === "worker" &&
        row.ZoneId != null
      ) {
        const z = await pool
          .request()
          .input("userId", sql.Int, userId)
          .input("zoneId", sql.Int, row.ZoneId)
          .query(
            `SELECT TOP 1 1 AS ok FROM dbo.UserZoneAssignments
             WHERE UserId = @userId AND ZoneId = @zoneId`,
          );
        allowed = Boolean(z.recordset[0]);
      }
      if (!allowed) return res.status(403).json({ error: gate.error || "Không có quyền xem" });
    }

    const r = await pool
      .request()
      .input("conversationId", sql.BigInt, conversationId)
      .query(
        `SELECT m.MessageId AS id,
                m.MessageText AS text,
                m.MessageType AS messageType,
                m.MediaUrl AS mediaUrl,
                m.SourceLang AS sourceLang,
                m.CreatedAt AS createdAt,
                u.UserId AS senderId,
                u.Username AS senderName,
                u.UserType AS sender
         FROM dbo.Messages m
         INNER JOIN dbo.Users u ON u.UserId = m.SenderId
         WHERE m.ConversationId = @conversationId
         ORDER BY m.CreatedAt ASC, m.MessageId ASC`,
      );

    const ids = r.recordset.map((row) => row.id);
    const trMap = {};
    if (ids.length) {
      const tr = await pool.request().query(
        `SELECT MessageId, TargetLang, TranslatedText
         FROM dbo.MessageTranslations
         WHERE MessageId IN (${ids.map((id) => Number(id)).join(",")})`,
      );
      for (const t of tr.recordset) {
        const key = String(t.MessageId);
        if (!trMap[key]) trMap[key] = {};
        trMap[key][t.TargetLang] = t.TranslatedText;
      }
    }

    res.json(
      r.recordset.map((row) => ({
        id: String(row.id),
        text: row.text,
        messageType: row.messageType || "text",
        mediaUrl: row.mediaUrl || null,
        sourceLang: row.sourceLang || null,
        sender: row.messageType === "system" ? "system" : row.sender,
        senderName: row.senderName,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
        translations: trMap[String(row.id)] || {},
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/manager/conversations/:id/messages", async (req, res) => {
  try {
    const conversationId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();
    const senderUserId = Number(req.body?.userId || 0);
    const messageType = String(req.body?.messageType || "text").toLowerCase();
    const mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).slice(0, 500) : null;
    if (!senderUserId) return res.status(400).json({ error: "Thiếu userId người gửi" });
    if (messageType === "image" && !mediaUrl) {
      return res.status(400).json({ error: "Tin ảnh cần mediaUrl" });
    }
    if (messageType !== "text" && messageType !== "image") {
      return res.status(400).json({ error: "messageType phải là text hoặc image" });
    }
    if (messageType === "text" && !text) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn" });
    }

    const pool = await getPool();
    const user = await loadUser(pool, senderUserId);
    if (!user) return res.status(401).json({ error: "User không hợp lệ" });
    const gate = await assertCanWriteConversation(pool, user, conversationId);
    if (!gate.ok) return res.status(403).json({ error: gate.error });

    const displayText = text || (messageType === "image" ? "[image]" : "");
    const sourceLang = resolveSourceLang(req.body?.sourceLang, displayText);
    const inserted = await pool
      .request()
      .input("conversationId", sql.BigInt, conversationId)
      .input("userId", sql.Int, senderUserId)
      .input("text", sql.NVarChar(sql.MAX), displayText)
      .input("messageType", sql.VarChar(20), messageType)
      .input("mediaUrl", sql.NVarChar(500), mediaUrl)
      .input("sourceLang", sql.VarChar(5), sourceLang)
      .query(
        `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, MediaUrl, SourceLang, CreatedAt)
         OUTPUT INSERTED.MessageId, INSERTED.CreatedAt, INSERTED.SourceLang, INSERTED.MediaUrl, INSERTED.MessageType
         VALUES (@conversationId, @userId, @text, @messageType, @mediaUrl, @sourceLang, GETDATE())`,
      );
    const msg = inserted.recordset[0];
    const incidentId = gate.meta?.IncidentId != null ? Number(gate.meta.IncidentId) : null;
    const zoneId = gate.meta?.ZoneId != null ? gate.meta.ZoneId : null;
    if (incidentId) {
      await pool
        .request()
        .input("incidentId", sql.BigInt, incidentId)
        .query(
          `UPDATE dbo.TaskIncidents
           SET IncidentStatus = 'processing'
           WHERE IncidentId = @incidentId AND IncidentStatus = 'pending'`,
        );
    }

    const participants = await participantUserIds(pool, conversationId);
    const messagePayload = {
      id: String(msg.MessageId),
      text: displayText,
      messageType: msg.MessageType || messageType,
      mediaUrl: msg.MediaUrl || mediaUrl,
      sourceLang: msg.SourceLang || sourceLang,
      sender: user.userType,
      senderName: user.username,
      createdAt: new Date(msg.CreatedAt).toISOString(),
      translations: {},
    };
    emitMessageNew({
      incidentId,
      conversationId,
      zoneId,
      message: messagePayload,
      participantUserIds: participants,
      preview: {
        lastMessage: messageType === "image" ? "[ảnh]" : displayText,
        lastMessageAt: messagePayload.createdAt,
        lastActivityAt: messagePayload.createdAt,
        sender: messagePayload.sender,
        senderName: messagePayload.senderName,
      },
    });
    void (async () => {
      try {
        await sendChatPush({
          userIds: participants,
          excludeUserId: senderUserId,
          title: `Chat · ${user.username}`,
          body: (messageType === "image" ? "[ảnh]" : displayText).slice(0, 120),
          data: {
            type: "chat",
            conversationId: String(conversationId),
            incidentId: incidentId != null ? String(incidentId) : "",
          },
        });
      } catch (e) {
        console.warn("[push]", e.message);
      }
    })();

    res.status(201).json(messagePayload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/manager/incidents/:id/messages", async (req, res) => {
  try {
    const incidentId = Number(req.params.id);
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem tin nhắn" });
    const gate = await assertCanReadIncident(pool, user, incidentId);
    if (!gate.ok) return res.status(403).json({ error: gate.error });

    const r = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT m.MessageId AS id,
                m.MessageText AS text,
                m.MessageType AS messageType,
                m.MediaUrl AS mediaUrl,
                m.SourceLang AS sourceLang,
                m.CreatedAt AS createdAt,
                u.UserId AS senderId,
                u.Username AS senderName,
                u.UserType AS sender
         FROM dbo.Messages m
         INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
         INNER JOIN dbo.Users u ON u.UserId = m.SenderId
         WHERE c.IncidentId = @incidentId
         ORDER BY m.CreatedAt ASC, m.MessageId ASC`,
      );

    const ids = r.recordset.map((row) => row.id);
    /** @type {Record<string, Partial<Record<'vi'|'en'|'ko', string>>>} */
    const trMap = {};
    if (ids.length) {
      const tr = await pool.request().query(
        `SELECT MessageId, TargetLang, TranslatedText
         FROM dbo.MessageTranslations
         WHERE MessageId IN (${ids.map((id) => Number(id)).join(",")})`,
      );
      for (const t of tr.recordset) {
        const key = String(t.MessageId);
        if (!trMap[key]) trMap[key] = {};
        trMap[key][t.TargetLang] = t.TranslatedText;
      }
    }

    res.json(
      r.recordset.map((row) => ({
        id: String(row.id),
        text: row.text,
        messageType: row.messageType || "text",
        mediaUrl: row.mediaUrl || null,
        sourceLang: row.sourceLang || null,
        sender: row.messageType === "system" ? "system" : row.sender,
        senderName: row.senderName,
        createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
        translations: trMap[String(row.id)] || {},
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/manager/incidents/:id/messages", async (req, res) => {
  try {
    const incidentId = Number(req.params.id);
    const text = String(req.body?.text || "").trim();
    const senderUserId = Number(req.body?.userId || 0);
    const messageType = String(req.body?.messageType || "text").toLowerCase();
    const mediaUrl = req.body?.mediaUrl ? String(req.body.mediaUrl).slice(0, 500) : null;
    if (!senderUserId) {
      return res.status(400).json({ error: "Thiếu userId người gửi" });
    }
    if (messageType === "image" && !mediaUrl) {
      return res.status(400).json({ error: "Tin ảnh cần mediaUrl" });
    }
    if (messageType !== "text" && messageType !== "image") {
      return res.status(400).json({ error: "messageType phải là text hoặc image" });
    }
    if (messageType === "text" && !text) {
      return res.status(400).json({ error: "Thiếu nội dung tin nhắn" });
    }

    const pool = await getPool();
    const user = await loadUser(pool, senderUserId);
    if (!user || !isWebRole(user.userType)) {
      return res.status(403).json({ error: "Chỉ manager/ceo gửi qua API này" });
    }

    const conv = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT c.ConversationId, c.IsActive, ti.IncidentStatus
         FROM dbo.Conversations c
         INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
         WHERE c.IncidentId = @incidentId`,
      );
    const row = conv.recordset[0];
    if (!row) return res.status(404).json({ error: "Không có phòng chat cho sự cố" });

    const gate = await assertCanWriteConversation(pool, user, row.ConversationId);
    if (!gate.ok) return res.status(403).json({ error: gate.error });

    const displayText = text || (messageType === "image" ? "[image]" : "");
    const sourceLang = resolveSourceLang(req.body?.sourceLang, displayText);
    const inserted = await pool
      .request()
      .input("conversationId", sql.BigInt, row.ConversationId)
      .input("userId", sql.Int, senderUserId)
      .input("text", sql.NVarChar(sql.MAX), displayText)
      .input("messageType", sql.VarChar(20), messageType)
      .input("mediaUrl", sql.NVarChar(500), mediaUrl)
      .input("sourceLang", sql.VarChar(5), sourceLang)
      .query(
        `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, MediaUrl, SourceLang, CreatedAt)
         OUTPUT INSERTED.MessageId, INSERTED.CreatedAt, INSERTED.SourceLang, INSERTED.MediaUrl, INSERTED.MessageType
         VALUES (@conversationId, @userId, @text, @messageType, @mediaUrl, @sourceLang, GETDATE())`,
      );

    const msg = inserted.recordset[0];

    await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `UPDATE dbo.TaskIncidents
         SET IncidentStatus = 'processing'
         WHERE IncidentId = @incidentId AND IncidentStatus = 'pending'`,
      );

    const meta = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT m.ZoneId AS zoneId
         FROM dbo.TaskIncidents ti
         INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
         INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
         WHERE ti.IncidentId = @incidentId`,
      );
    const zoneId = meta.recordset[0]?.zoneId;
    const participants = await participantUserIds(pool, row.ConversationId);
    const messagePayload = {
      id: String(msg.MessageId),
      text: displayText,
      messageType: msg.MessageType || messageType,
      mediaUrl: msg.MediaUrl || mediaUrl,
      sourceLang: msg.SourceLang || sourceLang,
      sender: user.userType,
      senderName: user.username,
      createdAt: new Date(msg.CreatedAt).toISOString(),
      translations: {},
    };
    emitMessageNew({
      incidentId,
      conversationId: row.ConversationId,
      zoneId,
      message: messagePayload,
      participantUserIds: participants,
      preview: {
        lastMessage: messageType === "image" ? "[ảnh]" : displayText,
        lastMessageAt: messagePayload.createdAt,
        lastActivityAt: messagePayload.createdAt,
        sender: messagePayload.sender,
        senderName: messagePayload.senderName,
      },
    });
    void (async () => {
      try {
        await sendChatPush({
          userIds: participants.length
            ? participants
            : (await recipientsForIncident(incidentId)).map((r) => r.userId),
          excludeUserId: senderUserId,
          title: `Chat · ${user.username}`,
          body: (messageType === "image" ? "[ảnh]" : displayText).slice(0, 120),
          data: {
            type: "chat",
            incidentId: String(incidentId),
          },
        });
      } catch (e) {
        console.warn("[push]", e.message);
      }
    })();

    res.status(201).json(messagePayload);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/manager/messages/:messageId/translate", async (req, res) => {
  try {
    const messageId = Number(req.params.messageId);
    if (!Number.isFinite(messageId) || messageId <= 0) {
      return res.status(400).json({ error: "messageId không hợp lệ" });
    }
    const targetLang = String(req.body?.targetLang || "").toLowerCase();
    if (!["vi", "en", "ko"].includes(targetLang)) {
      return res.status(400).json({ error: "targetLang phải là vi | en | ko" });
    }

    const pool = await getPool();
    const msg = await pool
      .request()
      .input("messageId", sql.BigInt, messageId)
      .query(
        `SELECT MessageId, MessageText, SourceLang FROM dbo.Messages WHERE MessageId = @messageId`,
      );
    const row = msg.recordset[0];
    if (!row) return res.status(404).json({ error: "Không tìm thấy tin nhắn" });

    const cached = await pool
      .request()
      .input("messageId", sql.BigInt, messageId)
      .input("lang", sql.VarChar(5), targetLang)
      .query(
        `SELECT TOP 1 TranslatedText FROM dbo.MessageTranslations
         WHERE MessageId = @messageId AND TargetLang = @lang`,
      );

    const sourceLang = resolveSourceLang(row.SourceLang, row.MessageText);
    let translatedText = cached.recordset[0]?.TranslatedText || null;
    if (!translatedText) {
      translatedText = await translateMessageText(row.MessageText, targetLang, sourceLang);
      await pool
        .request()
        .input("messageId", sql.BigInt, messageId)
        .input("lang", sql.VarChar(5), targetLang)
        .input("text", sql.NVarChar(sql.MAX), translatedText)
        .query(
          `INSERT INTO dbo.MessageTranslations (MessageId, TargetLang, TranslatedText, TranslatedAt)
           VALUES (@messageId, @lang, @text, GETDATE())`,
        );
    }

    const all = await pool
      .request()
      .input("messageId", sql.BigInt, messageId)
      .query(
        `SELECT TargetLang, TranslatedText FROM dbo.MessageTranslations WHERE MessageId = @messageId`,
      );
    /** @type {Partial<Record<'vi'|'en'|'ko', string>>} */
    const translations = { [sourceLang]: row.MessageText };
    for (const t of all.recordset) translations[t.TargetLang] = t.TranslatedText;
    translations[targetLang] = translatedText;

    res.json({
      messageId: String(messageId),
      targetLang,
      sourceLang,
      translatedText,
      text: row.MessageText,
      translations,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/manager/incidents/:id/resolve", async (req, res) => {
  try {
    const incidentId = Number(req.params.id);
    const userId = Number(req.body?.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo resolve" });
    const gate = await assertCanResolveIncident(pool, user, incidentId);
    if (!gate.ok) {
      const status = gate.error === "Không tìm thấy sự cố" ? 404
        : gate.error === "Sự cố đã resolved" ? 409
        : 403;
      return res.status(status).json({ error: gate.error });
    }

    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const row = gate.meta;
      if (!row) {
        await tx.rollback();
        return res.status(404).json({ error: "Không tìm thấy sự cố" });
      }

      await new sql.Request(tx)
        .input("incidentId", sql.BigInt, incidentId)
        .query(
          `UPDATE dbo.TaskIncidents
           SET IncidentStatus = 'resolved', ResolvedAt = GETDATE()
           WHERE IncidentId = @incidentId`,
        );

      await new sql.Request(tx)
        .input("machineId", sql.Int, row.MachineId)
        .query(`UPDATE dbo.Machines SET CurrentStatus = 'normal' WHERE MachineId = @machineId`);

      if (row.ConversationId) {
        await new sql.Request(tx)
          .input("conversationId", sql.BigInt, row.ConversationId)
          .query(`UPDATE dbo.Conversations SET IsActive = 0 WHERE ConversationId = @conversationId`);

        const sysUser = await new sql.Request(tx).query(
          `SELECT TOP 1 UserId FROM dbo.Users
           WHERE IsActive = 1 AND UserType IN ('ceo','manager','admin')
           ORDER BY CASE UserType WHEN 'ceo' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END`,
        );
        const sysUserId = sysUser.recordset[0]?.UserId;
        if (sysUserId) {
          await new sql.Request(tx)
            .input("conversationId", sql.BigInt, row.ConversationId)
            .input("userId", sql.Int, sysUserId)
            .query(
              `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, SourceLang, CreatedAt)
               VALUES (@conversationId, @userId,
                 N'Quản lý đã xác nhận SỬA XONG. Phòng chat đã khóa.',
                 'system', 'vi', GETDATE())`,
            );
        }
      }

      await tx.commit();

      const zoneId = row.ZoneId;
      const participants = row.ConversationId
        ? await participantUserIds(pool, row.ConversationId)
        : [];
      const systemMsg = {
        id: `sys-${incidentId}-${Date.now()}`,
        text: "Quản lý đã xác nhận SỬA XONG. Phòng chat đã khóa.",
        sender: "system",
        senderName: "system",
        createdAt: new Date().toISOString(),
        translations: {},
      };
      emitIncidentResolved({
        incidentId,
        conversationId: row.ConversationId,
        zoneId,
        incidentStatus: "resolved",
        isActive: false,
        message: systemMsg,
        participantUserIds: participants,
      });
      emitMessageNew({
        incidentId,
        conversationId: row.ConversationId,
        zoneId,
        message: systemMsg,
        participantUserIds: participants,
        preview: {
          lastMessage: systemMsg.text,
          lastMessageAt: systemMsg.createdAt,
          lastActivityAt: systemMsg.createdAt,
          sender: "system",
          senderName: "system",
        },
      });

      res.json({ ok: true, incidentId, incidentStatus: "resolved" });
    } catch (e) {
      await tx.rollback();
      throw e;
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Dashboard stats for date range — ?userId= bắt buộc */
app.get("/api/manager/dashboard-stats", async (req, res) => {
  try {
    const from = String(req.query.from || todayIso()).slice(0, 10);
    const to = String(req.query.to || todayIso()).slice(0, 10);
    const grain = String(req.query.grain || "day").toLowerCase();
    const grainSafe = grain === "month" || grain === "week" ? grain : "day";
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });

    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem dashboard" });

    const dcScope = dailyCheckScopeSql(user.userType);
    const bindUser = (r) => {
      if (user.userType === USER_TYPES.MANAGER) r.input("userId", sql.Int, userId);
      return r;
    };

    const bucketExpr =
      grainSafe === "month"
        ? `CONVERT(varchar(7), dc.CheckDate, 126)`
        : grainSafe === "week"
          ? `CONVERT(varchar(10), DATEADD(day, 1 - DATEPART(weekday, dc.CheckDate), dc.CheckDate), 23)`
          : `CONVERT(varchar(10), dc.CheckDate, 23)`;

    const seriesR = await bindUser(
      pool.request().input("from", sql.Date, from).input("to", sql.Date, to),
    ).query(
      `SELECT
          ${bucketExpr} AS bucket,
          SUM(CASE WHEN dc.CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
          SUM(CASE WHEN dc.CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
          SUM(CASE WHEN dc.CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing
       FROM dbo.DailyChecks dc
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
       ${dcScope}
       GROUP BY ${bucketExpr}
       ORDER BY bucket`,
    );

    const totalsR = await bindUser(
      pool.request().input("from", sql.Date, from).input("to", sql.Date, to),
    ).query(
      `SELECT
          SUM(CASE WHEN dc.CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
          SUM(CASE WHEN dc.CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
          SUM(CASE WHEN dc.CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing,
          COUNT(*) AS total
       FROM dbo.DailyChecks dc
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
       ${dcScope}`,
    );

    const zoneR = await bindUser(
      pool.request().input("from", sql.Date, from).input("to", sql.Date, to),
    ).query(
      `SELECT
          z.ZoneCode AS zoneCode,
          z.ZoneName AS zoneName,
          SUM(CASE WHEN dc.CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
          SUM(CASE WHEN dc.CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
          SUM(CASE WHEN dc.CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing,
          COUNT(*) AS total
       FROM dbo.DailyChecks dc
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
       ${dcScope}
       GROUP BY z.ZoneCode, z.ZoneName
       ORDER BY z.ZoneCode`,
    );

    const incR = await bindUser(
      pool.request().input("from", sql.Date, from).input("to", sql.Date, to),
    ).query(
      `SELECT
          SUM(CASE WHEN ti.IncidentStatus = 'pending' THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN ti.IncidentStatus = 'processing' THEN 1 ELSE 0 END) AS processing,
          SUM(CASE WHEN ti.IncidentStatus = 'resolved' THEN 1 ELSE 0 END) AS resolved
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
       ${dcScope}`,
    );

    const t = totalsR.recordset[0] || {};
    const ok = t.ok || 0;
    const ng = t.ng || 0;
    const missing = t.missing || 0;
    const total = t.total || 0;
    const checked = ok + ng;
    const compliance = total === 0 ? 0 : Math.round((checked / total) * 1000) / 10;
    const inc = incR.recordset[0] || {};

    res.json({
      from,
      to,
      grain: grainSafe,
      totals: { ok, ng, missing, total, compliance },
      series: seriesR.recordset.map((r) => ({
        bucket:
          r.bucket instanceof Date
            ? r.bucket.toISOString().slice(0, 10)
            : String(r.bucket || "").slice(0, 10),
        ok: Number(r.ok) || 0,
        ng: Number(r.ng) || 0,
        missing: Number(r.missing) || 0,
      })),
      byZone: zoneR.recordset.map((r) => ({
        zoneCode: r.zoneCode,
        zoneName: r.zoneName,
        ok: Number(r.ok) || 0,
        ng: Number(r.ng) || 0,
        missing: Number(r.missing) || 0,
        total: Number(r.total) || 0,
      })),
      incidentsByStatus: {
        pending: inc.pending || 0,
        processing: inc.processing || 0,
        resolved: inc.resolved || 0,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Inspection log (DailyChecks history) — ?userId= bắt buộc */
app.get("/api/manager/inspection-log", async (req, res) => {
  try {
    const from = String(req.query.from || todayIso()).slice(0, 10);
    const to = String(req.query.to || todayIso()).slice(0, 10);
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem nhật ký" });

    const dcScope = dailyCheckScopeSql(user.userType);
    const request = pool.request().input("from", sql.Date, from).input("to", sql.Date, to);
    if (user.userType === USER_TYPES.MANAGER) request.input("userId", sql.Int, userId);

    const r = await request.query(
      `SELECT
          dc.CheckId AS checkId,
          CONVERT(varchar(10), dc.CheckDate, 23) AS sessionDate,
          m.MachineCode AS deviceCode,
          m.MachineName AS deviceName,
          z.ZoneCode AS zoneCode,
          z.ZoneName AS zoneName,
          dc.CheckStatus AS checkStatus,
          dc.CheckedBy AS checkedBy,
          dc.SubmittedAt AS checkedAt,
          s.ShiftCode AS shiftCode,
          s.ShiftName AS shiftLabel,
          ti.ErrorDescription AS reason
       FROM dbo.DailyChecks dc
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       INNER JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
       LEFT JOIN dbo.TaskIncidents ti ON ti.CheckId = dc.CheckId
       WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
       ${dcScope}
       ORDER BY dc.CheckDate DESC, dc.SubmittedAt DESC, m.MachineCode`,
    );

    res.json(
      r.recordset.map((row) => ({
        checkId: String(row.checkId),
        sessionDate: row.sessionDate,
        deviceCode: row.deviceCode,
        deviceName: row.deviceName,
        zoneCode: row.zoneCode,
        zoneName: row.zoneName,
        checkStatus: row.checkStatus,
        checkedBy: row.checkedBy || null,
        checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
        shiftCode: row.shiftCode,
        shiftLabel: row.shiftLabel,
        reason: row.reason || null,
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** After deadline: auto-insert MISSING for unchecked machines (idempotent) */
app.post("/api/checks/finalize-shift", async (req, res) => {
  try {
    const pool = await getPool();
    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    const shift = pickShift(shifts.recordset);
    if (!shift) return res.status(404).json({ error: "Chưa có ca trong DB" });

    if (!isPastDeadline(shift)) {
      return res.json({
        ok: true,
        inserted: 0,
        skipped: true,
        reason: "Chưa đến deadline — form vẫn mở",
        formDeadlineTime: timeToHm(shift.FormDeadlineTime),
      });
    }

    const date = todayIso();
    const inserted = await finalizeShiftMissing(pool, shift, date);
    res.json({
      ok: true,
      inserted,
      skipped: false,
      sessionDate: date,
      shiftId: shift.ShiftId,
      shiftCode: shift.ShiftCode,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

attachChatSocket(httpServer);

app.get("/api/push/vapid-public-key", (_req, res) => {
  const key = getVapidPublicKey();
  if (!key) return res.status(404).json({ error: "VAPID chưa cấu hình" });
  res.json({ publicKey: key });
});

app.post("/api/push/register", async (req, res) => {
  try {
    const userId = Number(req.body?.userId || 0);
    const platform = String(req.body?.platform || "").toLowerCase();
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    if (platform !== "android" && platform !== "web") {
      return res.status(400).json({ error: "platform phải là android | web" });
    }
    const token = String(req.body?.token || req.body?.endpoint || "").trim();
    if (!token) return res.status(400).json({ error: "Thiếu token/endpoint" });

    await upsertPushToken({
      userId,
      platform,
      token,
      endpoint: req.body?.endpoint || (platform === "web" ? token : null),
      p256dh: req.body?.p256dh || req.body?.keys?.p256dh || null,
      auth: req.body?.auth || req.body?.keys?.auth || null,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Đánh dấu đã đọc phòng chat (cập nhật badge unread realtime) */
app.post("/api/chat/mark-read", async (req, res) => {
  try {
    const userId = Number(req.body?.userId || 0);
    const conversationId = Number(req.body?.conversationId || 0);
    const incidentId = Number(req.body?.incidentId || 0);
    if (!userId || (!conversationId && !incidentId)) {
      return res.status(400).json({ error: "Cần userId và conversationId hoặc incidentId" });
    }
    const result = await markConversationRead(userId, {
      conversationId: conversationId || undefined,
      incidentId: incidentId || undefined,
    });
    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

function parseReportMeta(body = {}) {
  const direction = String(body.direction || "exported").toLowerCase();
  const source = String(body.source || "manager_report").toLowerCase();
  return {
    direction: ["exported", "sent", "received"].includes(direction) ? direction : "exported",
    source: ["manager_report", "checker_report", "manual_upload"].includes(source)
      ? source
      : "manager_report",
    periodKind: body.periodKind ? String(body.periodKind).slice(0, 20) : null,
    periodLabel: body.periodLabel ? String(body.periodLabel).slice(0, 100) : null,
    dateFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(body.dateFrom || ""))
      ? String(body.dateFrom).slice(0, 10)
      : null,
    dateTo: /^\d{4}-\d{2}-\d{2}$/.test(String(body.dateTo || ""))
      ? String(body.dateTo).slice(0, 10)
      : null,
    shiftCode: body.shiftCode ? String(body.shiftCode).toUpperCase().slice(0, 20) : null,
    zoneCodes: body.zoneCodes ? String(body.zoneCodes).slice(0, 200) : null,
  };
}

/** Thư viện PDF — list theo owner */
app.get("/api/manager/report-documents", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ manager/ceo xem thư viện PDF" });
    const direction = req.query.direction ? String(req.query.direction) : undefined;
    const source = req.query.source ? String(req.query.source) : undefined;
    const rows = await listReportDocuments(userId, { direction, source });
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Lưu PDF vào thư viện (exported / manual) */
app.post("/api/manager/report-documents", (req, res) => {
  reportUpload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload thất bại" });
    try {
      const userId = Number(req.body?.userId || 0);
      if (!userId) return res.status(400).json({ error: "Thiếu userId" });
      if (!req.file?.buffer?.length) return res.status(400).json({ error: "Thiếu file PDF" });
      const pool = await getPool();
      const user = await requireWebViewer(pool, userId);
      if (!user) return res.status(403).json({ error: "Chỉ manager/ceo lưu PDF" });

      const meta = parseReportMeta(req.body);
      const saved = await insertReportDocument({
        ownerUserId: userId,
        direction: meta.direction === "received" ? "exported" : meta.direction,
        buffer: req.file.buffer,
        fileName: req.body?.fileName || req.file.originalname || "report.pdf",
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        fromUserType: user.userType,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: meta.source,
      });
      res.status(201).json(saved);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });
});

/** Manager gửi báo cáo PDF lên CEO — 1 file, 2 bản ghi (sent + received) */
app.post("/api/manager/report-documents/send-to-ceo", (req, res) => {
  reportUpload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload thất bại" });
    try {
      const userId = Number(req.body?.userId || 0);
      if (!userId) return res.status(400).json({ error: "Thiếu userId" });
      if (!req.file?.buffer?.length) return res.status(400).json({ error: "Thiếu file PDF" });
      const pool = await getPool();
      const user = await requireWebViewer(pool, userId);
      if (!user) return res.status(403).json({ error: "Chỉ manager/ceo gửi PDF" });
      if (user.userType !== USER_TYPES.MANAGER && user.userType !== USER_TYPES.CEO) {
        return res.status(403).json({ error: "Không có quyền gửi báo cáo" });
      }
      if (user.userType === USER_TYPES.CEO) {
        return res.status(400).json({ error: "CEO không gửi báo cáo lên chính mình — hãy Xuất PDF" });
      }

      const ceoId = await findPrimaryCeoUserId();
      if (!ceoId) return res.status(404).json({ error: "Không tìm thấy tài khoản CEO" });

      const meta = parseReportMeta({ ...req.body, direction: "sent", source: "manager_report" });
      const fileName = req.body?.fileName || req.file.originalname || "report.pdf";

      const sent = await insertReportDocument({
        ownerUserId: userId,
        direction: "sent",
        buffer: req.file.buffer,
        fileName,
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        toUserId: ceoId,
        fromUserType: user.userType,
        toUserType: USER_TYPES.CEO,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: "manager_report",
      });

      const received = await insertReportDocument({
        ownerUserId: ceoId,
        direction: "received",
        buffer: null,
        storagePath: sent.storagePath,
        fileName,
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        toUserId: ceoId,
        fromUserType: user.userType,
        toUserType: USER_TYPES.CEO,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: "manager_report",
      });

      res.status(201).json({ sent, received, toUserId: ceoId });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });
});

/** Tải PDF từ thư viện (chỉ owner) */
app.get("/api/manager/report-documents/:id/file", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    const documentId = Number(req.params.id);
    if (!userId || !documentId) {
      return res.status(400).json({ error: "Thiếu userId hoặc documentId" });
    }
    const pool = await getPool();
    const user = await requireWebViewer(pool, userId);
    if (!user) return res.status(403).json({ error: "Không có quyền" });
    const doc = await getOwnedDocument(userId, documentId);
    if (!doc) return res.status(404).json({ error: "Không tìm thấy tài liệu" });
    const abs = absoluteReportPath(doc.storagePath);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: "File không còn trên server" });
    res.setHeader("Content-Type", doc.contentType || "application/pdf");
    const safeName = String(doc.fileName || "report.pdf").replace(/["\r\n]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader("Content-Length", String(fs.statSync(abs).size));
    fs.createReadStream(abs).pipe(res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

function parseCheckerPeriod(query = {}) {
  const modeRaw = String(query.mode || "day").trim().toLowerCase();
  const mode =
    modeRaw === "month" || modeRaw === "year" ? modeRaw : "day";
  const today = new Date();
  const yyyy = today.getFullYear();
  const mm = today.getMonth() + 1;
  const monthRaw = Number(query.month || 0);
  const yearRaw = Number(query.year || 0);
  const dateRaw = String(query.date || todayIso()).trim().slice(0, 10);
  if (mode === "year") {
    const year = yearRaw >= 2000 && yearRaw <= 3000 ? yearRaw : yyyy;
    return {
      mode,
      dateFrom: `${year}-01-01`,
      dateTo: `${year}-12-31`,
      periodLabel: String(year),
    };
  }
  if (mode === "month") {
    const year = yearRaw >= 2000 && yearRaw <= 3000 ? yearRaw : yyyy;
    const month = monthRaw >= 1 && monthRaw <= 12 ? monthRaw : mm;
    const from = new Date(year, month - 1, 1);
    const to = new Date(year, month, 0);
    const dateFrom = `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, "0")}-${String(from.getDate()).padStart(2, "0")}`;
    const dateTo = `${to.getFullYear()}-${String(to.getMonth() + 1).padStart(2, "0")}-${String(to.getDate()).padStart(2, "0")}`;
    return {
      mode,
      dateFrom,
      dateTo,
      periodLabel: `${String(month).padStart(2, "0")}/${year}`,
    };
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : todayIso();
  return { mode, dateFrom: date, dateTo: date, periodLabel: date };
}

/**
 * Checker summary — plant-wide (optional zone), supports day/month/year windows.
 * ?userId=&mode=day|month|year&date=&month=&year=&shift=DAY|NIGHT&zoneId=
 */
app.get("/api/tablet/checker-summary", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await loadUser(pool, userId);
    if (!user || user.userType !== USER_TYPES.CHECKER) {
      return res.status(403).json({ error: "Chỉ checker xem tổng hợp này" });
    }

    const period = parseCheckerPeriod(req.query);
    const shiftCodeFilter = parseShiftFilter(req.query.shift);
    const zoneId = Number(req.query.zoneId || 0) || null;

    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    if (!shifts.recordset.length) {
      return res.status(404).json({ error: "Chưa có ca trong DB" });
    }
    const filterShift = shiftCodeFilter
      ? shifts.recordset.find((s) => s.ShiftCode === shiftCodeFilter)
      : null;

    const reqSql = pool
      .request()
      .input("dateFrom", sql.Date, period.dateFrom)
      .input("dateTo", sql.Date, period.dateTo);
    let shiftAnd = "";
    if (filterShift) {
      reqSql.input("shiftId", sql.Int, filterShift.ShiftId);
      shiftAnd = ` AND dc2.ShiftId = @shiftId`;
    }
    let zoneWhere = "";
    if (zoneId) {
      reqSql.input("zoneId", sql.Int, zoneId);
      zoneWhere = " AND m.ZoneId = @zoneId";
    }

    const r = await reqSql.query(
      `SELECT
          m.MachineId AS machineId,
          m.MachineCode AS deviceCode,
          m.MachineName AS deviceName,
          z.ZoneId AS zoneId,
          z.ZoneCode AS zoneCode,
          z.ZoneName AS zoneName,
          dc.CheckStatus AS checkStatus,
          dc.CheckedBy AS checkedBy,
          dc.SubmittedAt AS checkedAt,
          dc.CheckDate AS checkDate,
          s.ShiftCode AS shiftCode
       FROM dbo.Machines m
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       OUTER APPLY (
         SELECT TOP 1 dc2.CheckStatus, dc2.CheckedBy, dc2.SubmittedAt, dc2.ShiftId, dc2.CheckDate
         FROM dbo.DailyChecks dc2
         WHERE dc2.MachineId = m.MachineId
           AND dc2.CheckDate >= @dateFrom
           AND dc2.CheckDate <= @dateTo
           AND ISNULL(dc2.CheckPass, 'worker') = 'checker'
           ${shiftAnd}
         ORDER BY dc2.CheckDate DESC, dc2.SubmittedAt DESC, dc2.CheckId DESC
       ) dc
       LEFT JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
       WHERE 1 = 1 ${zoneWhere}
       ORDER BY z.ZoneCode, m.MachineCode`,
    );

    const machines = r.recordset.map((row) => {
      let reportStatus = "unchecked";
      if (row.checkStatus === "MISSING") reportStatus = "missing";
      else if (row.checkStatus === "NG") reportStatus = "ng";
      else if (row.checkStatus === "OK") reportStatus = "ok";
      else if (!row.checkStatus) reportStatus = "unchecked";
      return {
        machineId: row.machineId,
        deviceCode: row.deviceCode,
        deviceName: row.deviceName,
        zoneId: row.zoneId,
        zoneCode: row.zoneCode,
        zoneName: row.zoneName,
        checkStatus: row.checkStatus || null,
        reportStatus,
        checkedBy: row.checkedBy || null,
        checkedAt: row.checkedAt ? new Date(row.checkedAt).toISOString() : null,
        shiftCode: row.shiftCode || filterShift?.ShiftCode || null,
        checkDate: row.checkDate
          ? new Date(row.checkDate).toISOString().slice(0, 10)
          : null,
      };
    });

    const summary = {
      total: machines.length,
      ok: machines.filter((m) => m.reportStatus === "ok").length,
      ng: machines.filter((m) => m.reportStatus === "ng").length,
      missing: machines.filter((m) => m.reportStatus === "missing").length,
      unchecked: machines.filter((m) => m.reportStatus === "unchecked").length,
      sessionDate: period.periodLabel,
      shiftCode: filterShift?.ShiftCode || null,
      zoneId,
      periodMode: period.mode,
      dateFrom: period.dateFrom,
      dateTo: period.dateTo,
    };
    const checked = summary.ok + summary.ng;
    summary.compliance =
      summary.total === 0 ? 0 : Math.round((checked / summary.total) * 1000) / 10;

    res.json({ summary, machines });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

async function requireChecker(pool, userId) {
  const user = await loadUser(pool, userId);
  if (!user || user.userType !== USER_TYPES.CHECKER) return null;
  return user;
}

/** Kho PDF của checker */
app.get("/api/tablet/report-documents", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    if (!userId) return res.status(400).json({ error: "Thiếu userId" });
    const pool = await getPool();
    const user = await requireChecker(pool, userId);
    if (!user) return res.status(403).json({ error: "Chỉ checker xem kho PDF" });
    const rows = await listReportDocuments(userId, {
      direction: req.query.direction ? String(req.query.direction) : undefined,
      source: req.query.source ? String(req.query.source) : undefined,
      shiftCode: req.query.shiftCode ? String(req.query.shiftCode) : undefined,
      zoneCode: req.query.zoneCode ? String(req.query.zoneCode) : undefined,
      periodKind: req.query.periodKind ? String(req.query.periodKind) : undefined,
      year: Number(req.query.year || 0) || undefined,
      month: Number(req.query.month || 0) || undefined,
    });
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/tablet/report-documents/:id/file", async (req, res) => {
  try {
    const userId = Number(req.query.userId || 0);
    const documentId = Number(req.params.id);
    if (!userId || !documentId) {
      return res.status(400).json({ error: "Thiếu userId hoặc documentId" });
    }
    const pool = await getPool();
    const user = await requireChecker(pool, userId);
    if (!user) return res.status(403).json({ error: "Không có quyền" });
    const doc = await getOwnedDocument(userId, documentId);
    if (!doc) return res.status(404).json({ error: "Không tìm thấy tài liệu" });
    const abs = absoluteReportPath(doc.storagePath);
    if (!fs.existsSync(abs)) return res.status(404).json({ error: "File không còn trên server" });
    res.setHeader("Content-Type", doc.contentType || "application/pdf");
    const safeName = String(doc.fileName || "report.pdf").replace(/["\r\n]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    );
    res.setHeader("Content-Length", String(fs.statSync(abs).size));
    fs.createReadStream(abs).pipe(res);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Checker lưu PDF vào kho riêng (exported) — chưa gửi CEO */
app.post("/api/tablet/report-documents", (req, res) => {
  reportUpload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload thất bại" });
    try {
      const userId = Number(req.body?.userId || 0);
      if (!userId) return res.status(400).json({ error: "Thiếu userId" });
      if (!req.file?.buffer?.length) return res.status(400).json({ error: "Thiếu file PDF" });
      const pool = await getPool();
      const user = await requireChecker(pool, userId);
      if (!user) return res.status(403).json({ error: "Chỉ checker lưu kho PDF này" });

      const meta = parseReportMeta({
        ...req.body,
        direction: "exported",
        source: "checker_report",
      });
      const fileName = req.body?.fileName || req.file.originalname || "checker-report.pdf";
      const saved = await insertReportDocument({
        ownerUserId: userId,
        direction: "exported",
        buffer: req.file.buffer,
        fileName,
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        fromUserType: user.userType,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: "checker_report",
      });
      res.status(201).json(saved);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });
});

/** Checker gửi / lưu PDF báo cáo lên CEO */
app.post("/api/tablet/report-documents/send-to-ceo", (req, res) => {
  reportUpload.single("file")(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.message || "Upload thất bại" });
    try {
      const userId = Number(req.body?.userId || 0);
      if (!userId) return res.status(400).json({ error: "Thiếu userId" });
      if (!req.file?.buffer?.length) return res.status(400).json({ error: "Thiếu file PDF" });
      const pool = await getPool();
      const user = await requireChecker(pool, userId);
      if (!user) return res.status(403).json({ error: "Chỉ checker gửi báo cáo này" });

      const ceoId = await findPrimaryCeoUserId();
      if (!ceoId) return res.status(404).json({ error: "Không tìm thấy tài khoản CEO" });

      const meta = parseReportMeta({
        ...req.body,
        direction: "sent",
        source: "checker_report",
      });
      const fileName = req.body?.fileName || req.file.originalname || "checker-report.pdf";

      const sent = await insertReportDocument({
        ownerUserId: userId,
        direction: "sent",
        buffer: req.file.buffer,
        fileName,
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        toUserId: ceoId,
        fromUserType: user.userType,
        toUserType: USER_TYPES.CEO,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: "checker_report",
      });

      const received = await insertReportDocument({
        ownerUserId: ceoId,
        direction: "received",
        buffer: null,
        storagePath: sent.storagePath,
        fileName,
        contentType: req.file.mimetype || "application/pdf",
        fromUserId: userId,
        toUserId: ceoId,
        fromUserType: user.userType,
        toUserType: USER_TYPES.CEO,
        periodKind: meta.periodKind,
        periodLabel: meta.periodLabel,
        dateFrom: meta.dateFrom,
        dateTo: meta.dateTo,
        shiftCode: meta.shiftCode,
        zoneCodes: meta.zoneCodes,
        source: "checker_report",
      });

      res.status(201).json({ sent, received, toUserId: ceoId });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });
});

void ensurePushTokensTable().catch((err) =>
  console.warn("[push] ensure table:", err.message),
);
void ensureReadStateTable().catch((err) =>
  console.warn("[chat-read] ensure table:", err.message),
);
void ensureReportDocumentsTable().catch((err) =>
  console.warn("[report-documents] ensure table:", err.message),
);

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`SmartFactory API http://0.0.0.0:${PORT}`);
  console.log(`DB ${dbLabel()}`);
  console.log("Socket.IO chat ready (typing + message events)");
  // Auto-flush unchecked machines to MISSING after form deadline
  void runDeadlineFinalizeJob();
  setInterval(() => void runDeadlineFinalizeJob(), 30_000);
});

function dbLabel() {
  return `${process.env.DB_SERVER || "localhost"}/${process.env.DB_DATABASE || "SmartFactoryDB"}`;
}

/** Dich demo (cache MessageTranslations) — glossary + MyMemory 2 chieu vi/en/ko */
function detectMessageLang(text) {
  const raw = String(text || "").trim();
  if (!raw) return "vi";
  if (/[\uac00-\ud7af]/.test(raw)) return "ko";
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(raw)) {
    return "vi";
  }
  if (/[a-zA-Z]{3,}/.test(raw) && !/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(raw)) {
    return "en";
  }
  return "vi";
}

/** Ưu tiên script thật của câu; claimed (UI locale) chỉ dùng khi không xung đột */
function resolveSourceLang(value, text) {
  const detected = detectMessageLang(text);
  const claimed = String(value || "").toLowerCase().trim();
  const valid = claimed === "vi" || claimed === "en" || claimed === "ko";

  // Tín hiệu mạnh từ nội dung luôn thắng locale UI
  if (detected === "ko") return "ko";
  if (detected === "vi") return "vi";
  // Latin không dấu: nếu client gắn vi (locale UI) → tin detect en
  if (detected === "en" && (!valid || claimed === "vi")) return "en";
  if (valid && claimed === detected) return claimed;
  if (valid && claimed !== "vi") return claimed;
  return detected;
}

function mockTranslate(text, targetLang) {
  const raw = String(text || "").trim();
  if (!raw) return raw;

  const glossary = [
    {
      vi: "TB2 phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử.",
      en: "TB2 detected unusual noise / strong vibration during test run.",
      ko: "TB2 시운전 중 이상 소음/강한 진동이 감지되었습니다.",
    },
    {
      vi: "TB4 đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến.",
      en: "TB4 HMI fault light blinking red — suspected sensor issue.",
      ko: "TB4 HMI 적색 고장등 점멸 — 센서 이상으로 의심됩니다.",
    },
    {
      vi: "TB2 có tiếng kêu lạ ở vòng bi, đã dừng máy.",
      en: "TB2 has unusual bearing noise; machine stopped.",
      ko: "TB2 베어링에서 이상 소음이 있어 기계를 정지했습니다.",
    },
    {
      vi: "Kiểm tra vòng bi số 2 và chụp thêm ảnh mặt bích.",
      en: "Check bearing #2 and take extra photos of the flange.",
      ko: "2번 베어링을 점검하고 플랜지 사진을 추가로 촬영하세요.",
    },
    {
      vi: "TB4 HMI báo lỗi cảm biến — đang chờ chỉ thị.",
      en: "TB4 HMI reports sensor fault — awaiting instructions.",
      ko: "TB4 HMI 센서 오류 보고 — 지시를 기다리는 중입니다.",
    },
    {
      vi: "Reset cảm biến, nếu còn lỗi thì đổi module I/O.",
      en: "Reset the sensor; if error persists, replace the I/O module.",
      ko: "센서를 리셋하고, 오류가 계속되면 I/O 모듈을 교체하세요.",
    },
    {
      vi: "Quản lý đã xác nhận SỬA XONG. Phòng chat đã khóa.",
      en: "Manager confirmed FIXED. Chat room locked.",
      ko: "관리자가 수리 완료를 확인했습니다. 채팅방이 잠겼습니다.",
    },
  ];

  const hit = glossary.find((g) => g.vi === raw || g.en === raw || g.ko === raw);
  if (hit) return hit[targetLang] || raw;

  if (targetLang === "en") return `[EN] ${raw}`;
  if (targetLang === "ko") return `[KO] ${raw}`;
  if (targetLang === "vi") return `[VI] ${raw}`;
  return raw;
}

async function translateViaMyMemory(text, sourceLang, targetLang) {
  const pair = `${sourceLang}|${targetLang}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${pair}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const out = String(data?.responseData?.translatedText || "").trim();
    if (!out || /^MYMEMORY WARNING/i.test(out)) return null;
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateMessageText(text, targetLang, knownSourceLang) {
  const raw = String(text || "").trim();
  if (!raw) return raw;

  let sourceLang = resolveSourceLang(knownSourceLang, raw);
  if (sourceLang === targetLang) {
    const detected = detectMessageLang(raw);
    if (detected === targetLang) return raw;
    sourceLang = detected;
  }

  const fromGlossary = mockTranslate(raw, targetLang);
  // Neu glossary cho ket qua "that" (khong phai prefix [EN]/[KO]/[VI]) thi dung luon
  if (
    fromGlossary &&
    fromGlossary !== raw &&
    !fromGlossary.startsWith("[EN] ") &&
    !fromGlossary.startsWith("[KO] ") &&
    !fromGlossary.startsWith("[VI] ")
  ) {
    return fromGlossary;
  }

  const online = await translateViaMyMemory(raw, sourceLang, targetLang);
  if (online) return online;

  return fromGlossary || raw;
}

// warm pool
getPool()
  .then(() => console.log("SQL Server connected"))
  .catch((err) => console.error("SQL connect failed:", err.message));
