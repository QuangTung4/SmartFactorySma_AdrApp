import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import bcrypt from "bcryptjs";
import { getPool, healthCheck, sql } from "./db.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: "2mb" }));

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
        `SELECT TOP 1 u.UserId, u.Username, u.PasswordHash, u.UserType, u.IsActive,
                z.ZoneId, z.ZoneCode, z.ZoneName
         FROM dbo.Users u
         LEFT JOIN dbo.UserZoneAssignments a ON a.UserId = u.UserId
         LEFT JOIN dbo.Zones z ON z.ZoneId = a.ZoneId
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

    res.json({
      userId: row.UserId,
      username: row.Username,
      userType: row.UserType,
      zoneId: row.ZoneId ?? null,
      zoneCode: row.ZoneCode ?? null,
      zoneName: row.ZoneName ?? null,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/zones", async (_req, res) => {
  try {
    const pool = await getPool();
    const r = await pool.request().query(
      `SELECT ZoneId AS id, ZoneCode AS code, ZoneName AS name
       FROM dbo.Zones
       ORDER BY ZoneId`,
    );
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
    const pool = await getPool();

    const r = await pool
      .request()
      .input("zoneId", sql.Int, zoneId)
      .input("date", sql.Date, date)
      .query(
        `SELECT m.MachineId AS id,
                m.MachineCode AS code,
                m.MachineName AS name,
                m.ZoneId AS zoneId,
                z.ZoneName AS location,
                m.CurrentStatus AS machineStatus,
                dc.CheckStatus AS checkStatus,
                dc.CheckedBy AS checkedBy,
                dc.SubmittedAt AS submittedAt
         FROM dbo.Machines m
         INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
         LEFT JOIN dbo.DailyChecks dc
           ON dc.MachineId = m.MachineId AND dc.CheckDate = @date
         WHERE m.ZoneId = @zoneId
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
        location: row.location,
        workStatus,
        checkStatus: row.checkStatus,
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
      .query(
        `SELECT CheckId, CheckStatus FROM dbo.DailyChecks
         WHERE MachineId = @machineId AND CheckDate = @date`,
      );
    if (existing.recordset.length) {
      return res.status(409).json({
        error: "Thiết bị đã có DailyCheck hôm nay",
        checkId: existing.recordset[0].CheckId,
        checkStatus: existing.recordset[0].CheckStatus,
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
        .query(
          `INSERT INTO dbo.DailyChecks
             (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, SubmittedAt)
           OUTPUT INSERTED.CheckId
           VALUES (@date, @shiftId, @machineId, @employeeId, @checkedBy, @status, GETDATE())`,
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
            `INSERT INTO dbo.Conversations (IncidentId, IsActive)
             OUTPUT INSERTED.ConversationId
             VALUES (@incidentId, 1)`,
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
      } else {
        await new sql.Request(tx)
          .input("machineId", sql.Int, machineId)
          .query(
            `UPDATE dbo.Machines SET CurrentStatus = 'normal' WHERE MachineId = @machineId`,
          );
      }

      await tx.commit();
      res.status(201).json({ checkId, incidentId, status, checkDate: date });
    } catch (e) {
      await tx.rollback();
      throw e;
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** KPI ca hiện tại — Phòng điều hành */
app.get("/api/manager/kpis", async (_req, res) => {
  try {
    const pool = await getPool();
    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    const shift = pickShift(shifts.recordset);
    if (!shift) return res.status(404).json({ error: "Chưa có ca trong DB" });

    const date = todayIso();
    const totalR = await pool.request().query(`SELECT COUNT(*) AS total FROM dbo.Machines`);
    const total = totalR.recordset[0].total || 0;

    const counts = await pool
      .request()
      .input("date", sql.Date, date)
      .input("shiftId", sql.Int, shift.ShiftId)
      .query(
        `SELECT
           SUM(CASE WHEN CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
           SUM(CASE WHEN CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
           SUM(CASE WHEN CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing
         FROM dbo.DailyChecks
         WHERE CheckDate = @date AND ShiftId = @shiftId`,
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

/** Bao cao thiet bi theo ngay (?date=YYYY-MM-DD). Mac dinh = hom nay. */
app.get("/api/manager/report-machines", async (req, res) => {
  try {
    const pool = await getPool();
    const shifts = await pool.request().query(
      `SELECT ShiftId, ShiftCode, ShiftName, FormOpenTime, FormDeadlineTime FROM dbo.Shifts`,
    );
    if (!shifts.recordset.length) {
      return res.status(404).json({ error: "Chưa có ca trong DB" });
    }

    const today = todayIso();
    const dateRaw = String(req.query.date || "").trim().slice(0, 10);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : today;
    const isToday = date === today;

    // Join theo ngay (moi may 1 phieu/ngay). Khong loc ShiftId de xem dung ca da luu.
    const r = await pool
      .request()
      .input("date", sql.Date, date)
      .query(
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
         LEFT JOIN dbo.DailyChecks dc
           ON dc.MachineId = m.MachineId
          AND dc.CheckDate = @date
         LEFT JOIN dbo.Shifts s ON s.ShiftId = dc.ShiftId
         LEFT JOIN dbo.TaskIncidents ti ON ti.CheckId = dc.CheckId
         ORDER BY
           CASE
             WHEN dc.CheckId IS NULL THEN 0
             WHEN dc.CheckStatus = 'MISSING' THEN 1
             WHEN dc.CheckStatus = 'NG' THEN 2
             ELSE 3
           END,
           z.ZoneCode, m.MachineCode`,
      );

    const rows = r.recordset.map((row) => {
      let reportStatus = "unchecked";
      if (!row.checkStatus) reportStatus = "unchecked";
      else if (row.checkStatus === "MISSING") reportStatus = "missing";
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
    const liveShift = pickShift(shifts.recordset);
    const shiftMeta = withShift
      ? {
          ShiftId: withShift._shiftId,
          ShiftCode: withShift._shiftCode,
          ShiftName: withShift._shiftLabel,
          FormDeadlineTime: withShift._deadline,
        }
      : liveShift;

    const canSubmit = isToday && shiftMeta ? inSubmitWindow(shiftMeta) : false;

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
      shiftCode: shiftMeta?.ShiftCode || null,
      shiftLabel: shiftMeta?.ShiftName || null,
      formDeadlineTime: timeToHm(shiftMeta?.FormDeadlineTime),
      isToday,
    };

    res.json({ summary, machines });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

/** Danh sách sự cố NG — ?date=YYYY-MM-DD lọc theo ngày kiểm; không có date = tất cả */
app.get("/api/manager/incidents", async (req, res) => {
  try {
    const pool = await getPool();
    const dateRaw = String(req.query.date || "").trim().slice(0, 10);
    const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw);

    const request = pool.request();
    let where = "";
    if (hasDate) {
      request.input("date", sql.Date, dateRaw);
      where = "WHERE dc.CheckDate = @date";
    }

    const r = await request.query(
      `SELECT ti.IncidentId AS incidentId,
              dc.CheckId AS checkId,
              m.MachineId AS machineId,
              m.MachineCode AS deviceCode,
              m.MachineName AS deviceName,
              z.ZoneCode AS zoneCode,
              z.ZoneName AS zoneName,
              dc.CheckStatus AS status,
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

/** Danh sách phòng chat (mọi tablet / sự cố) — tim theo ten o client */
app.get("/api/manager/conversations", async (_req, res) => {
  try {
    const pool = await getPool();
    const r = await pool.request().query(
      `SELECT
          c.ConversationId AS conversationId,
          c.IsActive AS isActive,
          ti.IncidentId AS incidentId,
          ti.IncidentStatus AS incidentStatus,
          ti.ErrorDescription AS reason,
          m.MachineCode AS deviceCode,
          m.MachineName AS deviceName,
          z.ZoneCode AS zoneCode,
          z.ZoneName AS zoneName,
          dc.CheckedBy AS checkedBy,
          tablet.Username AS tabletUsername,
          lastMsg.MessageText AS lastMessage,
          lastMsg.CreatedAt AS lastMessageAt,
          ISNULL(msgCount.Cnt, 0) AS messageCount
       FROM dbo.Conversations c
       INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
       OUTER APPLY (
         SELECT TOP 1 u.Username
         FROM dbo.ConversationParticipants cp
         INNER JOIN dbo.Users u ON u.UserId = cp.UserId
         WHERE cp.ConversationId = c.ConversationId AND u.UserType = 'tablet'
         ORDER BY cp.ParticipationId
       ) tablet
       OUTER APPLY (
         SELECT TOP 1 msg.MessageText, msg.CreatedAt
         FROM dbo.Messages msg
         WHERE msg.ConversationId = c.ConversationId
         ORDER BY msg.CreatedAt DESC, msg.MessageId DESC
       ) lastMsg
       OUTER APPLY (
         SELECT COUNT(*) AS Cnt FROM dbo.Messages msg2 WHERE msg2.ConversationId = c.ConversationId
       ) msgCount
       ORDER BY
         CASE WHEN c.IsActive = 1 AND ti.IncidentStatus <> 'resolved' THEN 0 ELSE 1 END,
         ISNULL(lastMsg.CreatedAt, dc.SubmittedAt) DESC`,
    );

    res.json(
      r.recordset.map((row) => ({
        conversationId: String(row.conversationId),
        incidentId: String(row.incidentId),
        isActive: !!(row.isActive === true || row.isActive === 1),
        incidentStatus: row.incidentStatus,
        reason: row.reason,
        deviceCode: row.deviceCode,
        deviceName: row.deviceName,
        zoneCode: row.zoneCode,
        zoneName: row.zoneName,
        checkedBy: row.checkedBy,
        tabletUsername: row.tabletUsername || null,
        displayName:
          row.tabletUsername ||
          row.checkedBy ||
          row.deviceCode ||
          "tablet",
        lastMessage: row.lastMessage || null,
        lastMessageAt: row.lastMessageAt
          ? new Date(row.lastMessageAt).toISOString()
          : null,
        messageCount: row.messageCount || 0,
      })),
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/manager/incidents/:id/messages", async (req, res) => {
  try {
    const incidentId = Number(req.params.id);
    const pool = await getPool();
    const r = await pool
      .request()
      .input("incidentId", sql.BigInt, incidentId)
      .query(
        `SELECT m.MessageId AS id,
                m.MessageText AS text,
                m.MessageType AS messageType,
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
    if (!text) return res.status(400).json({ error: "Thiếu nội dung tin nhắn" });

    const pool = await getPool();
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

    let userId = senderUserId;
    if (!userId) {
      const admin = await pool
        .request()
        .query(`SELECT TOP 1 UserId FROM dbo.Users WHERE UserType = 'admin' AND IsActive = 1`);
      userId = admin.recordset[0]?.UserId;
    }
    if (!userId) return res.status(400).json({ error: "Thiếu userId người gửi" });

    const inserted = await pool
      .request()
      .input("conversationId", sql.BigInt, row.ConversationId)
      .input("userId", sql.Int, userId)
      .input("text", sql.NVarChar(sql.MAX), text)
      .query(
        `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, CreatedAt)
         OUTPUT INSERTED.MessageId, INSERTED.CreatedAt
         VALUES (@conversationId, @userId, @text, 'text', GETDATE())`,
      );

    const msg = inserted.recordset[0];
    const user = await pool
      .request()
      .input("userId", sql.Int, userId)
      .query(`SELECT Username, UserType FROM dbo.Users WHERE UserId = @userId`);

    res.status(201).json({
      id: String(msg.MessageId),
      text,
      sender: user.recordset[0]?.UserType || "admin",
      senderName: user.recordset[0]?.Username || "admin",
      createdAt: new Date(msg.CreatedAt).toISOString(),
    });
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
        `SELECT MessageId, MessageText FROM dbo.Messages WHERE MessageId = @messageId`,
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

    let translatedText = cached.recordset[0]?.TranslatedText || null;
    if (!translatedText) {
      translatedText = await translateMessageText(row.MessageText, targetLang);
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
    const translations = { vi: row.MessageText };
    for (const t of all.recordset) translations[t.TargetLang] = t.TranslatedText;
    translations[targetLang] = translatedText;

    res.json({
      messageId: String(messageId),
      targetLang,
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
    const pool = await getPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const cur = await new sql.Request(tx)
        .input("incidentId", sql.BigInt, incidentId)
        .query(
          `SELECT ti.IncidentId, ti.IncidentStatus, dc.MachineId, c.ConversationId
           FROM dbo.TaskIncidents ti
           INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
           LEFT JOIN dbo.Conversations c ON c.IncidentId = ti.IncidentId
           WHERE ti.IncidentId = @incidentId`,
        );
      const row = cur.recordset[0];
      if (!row) {
        await tx.rollback();
        return res.status(404).json({ error: "Không tìm thấy sự cố" });
      }
      if (row.IncidentStatus === "resolved") {
        await tx.rollback();
        return res.status(409).json({ error: "Sự cố đã resolved" });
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

        const admin = await new sql.Request(tx).query(
          `SELECT TOP 1 UserId FROM dbo.Users WHERE UserType = 'admin'`,
        );
        const adminId = admin.recordset[0]?.UserId;
        if (adminId) {
          await new sql.Request(tx)
            .input("conversationId", sql.BigInt, row.ConversationId)
            .input("userId", sql.Int, adminId)
            .query(
              `INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, CreatedAt)
               VALUES (@conversationId, @userId,
                 N'Quản lý đã xác nhận SỬA XONG. Phòng chat đã khóa.',
                 'system', GETDATE())`,
            );
        }
      }

      await tx.commit();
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

/** Dashboard stats for date range */
app.get("/api/manager/dashboard-stats", async (req, res) => {
  try {
    const from = String(req.query.from || todayIso()).slice(0, 10);
    const to = String(req.query.to || todayIso()).slice(0, 10);
    const grain = String(req.query.grain || "day").toLowerCase();
    const grainSafe = grain === "month" || grain === "week" ? grain : "day";

    const pool = await getPool();

    const bucketExpr =
      grainSafe === "month"
        ? `CONVERT(varchar(7), dc.CheckDate, 126)`
        : grainSafe === "week"
          ? `CONVERT(varchar(10), DATEADD(day, 1 - DATEPART(weekday, dc.CheckDate), dc.CheckDate), 23)`
          : `CONVERT(varchar(10), dc.CheckDate, 23)`;

    const seriesR = await pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .query(
        `SELECT
            ${bucketExpr} AS bucket,
            SUM(CASE WHEN dc.CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
            SUM(CASE WHEN dc.CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
            SUM(CASE WHEN dc.CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing
         FROM dbo.DailyChecks dc
         WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to
         GROUP BY ${bucketExpr}
         ORDER BY bucket`,
      );

    const totalsR = await pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .query(
        `SELECT
            SUM(CASE WHEN CheckStatus = 'OK' THEN 1 ELSE 0 END) AS ok,
            SUM(CASE WHEN CheckStatus = 'NG' THEN 1 ELSE 0 END) AS ng,
            SUM(CASE WHEN CheckStatus = 'MISSING' THEN 1 ELSE 0 END) AS missing,
            COUNT(*) AS total
         FROM dbo.DailyChecks
         WHERE CheckDate >= @from AND CheckDate <= @to`,
      );

    const zoneR = await pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .query(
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
         GROUP BY z.ZoneCode, z.ZoneName
         ORDER BY z.ZoneCode`,
      );

    const incR = await pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .query(
        `SELECT
            SUM(CASE WHEN ti.IncidentStatus = 'pending' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN ti.IncidentStatus = 'processing' THEN 1 ELSE 0 END) AS processing,
            SUM(CASE WHEN ti.IncidentStatus = 'resolved' THEN 1 ELSE 0 END) AS resolved
         FROM dbo.TaskIncidents ti
         INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
         WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to`,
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

/** Inspection log (DailyChecks history) */
app.get("/api/manager/inspection-log", async (req, res) => {
  try {
    const from = String(req.query.from || todayIso()).slice(0, 10);
    const to = String(req.query.to || todayIso()).slice(0, 10);
    const pool = await getPool();
    const r = await pool
      .request()
      .input("from", sql.Date, from)
      .input("to", sql.Date, to)
      .query(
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

app.listen(PORT, "0.0.0.0", () => {
  console.log(`SmartFactory API http://0.0.0.0:${PORT}`);
  console.log(`DB ${dbLabel()}`);
  // Auto-flush unchecked machines to MISSING after form deadline
  void runDeadlineFinalizeJob();
  setInterval(() => void runDeadlineFinalizeJob(), 30_000);
});

function dbLabel() {
  return `${process.env.DB_SERVER || "localhost"}/${process.env.DB_DATABASE || "SmartFactoryDB"}`;
}

/** Dich demo (cache MessageTranslations) — glossary + MyMemory cho tin soan moi */
function mockTranslate(text, targetLang) {
  const raw = String(text || "").trim();
  if (!raw) return raw;
  if (targetLang === "vi") return raw;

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
  return raw;
}

async function translateViaMyMemory(text, targetLang) {
  const pair = `vi|${targetLang}`;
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

async function translateMessageText(text, targetLang) {
  const raw = String(text || "").trim();
  if (!raw) return raw;
  if (targetLang === "vi") return raw;

  const fromGlossary = mockTranslate(raw, targetLang);
  // Neu glossary cho ket qua "that" (khong phai prefix [EN]/[KO]) thi dung luon
  if (
    fromGlossary &&
    fromGlossary !== raw &&
    !fromGlossary.startsWith("[EN] ") &&
    !fromGlossary.startsWith("[KO] ")
  ) {
    return fromGlossary;
  }

  const online = await translateViaMyMemory(raw, targetLang);
  if (online) return online;

  return fromGlossary || raw;
}

// warm pool
getPool()
  .then(() => console.log("SQL Server connected"))
  .catch((err) => console.error("SQL connect failed:", err.message));
