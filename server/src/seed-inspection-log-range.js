/**
 * Seed nhật ký ±5 ngày với số liệu KHÁC NHAU mỗi ngày
 * (OK / NG / MISSING hoặc unchecked) + mốc giờ đúng cửa sổ form.
 */
import { getPool, sql } from "./db.js";

function pad(n) {
  return String(n).padStart(2, "0");
}

function isoDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(base, delta) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + delta);
  return d;
}

function atTime(dateObj, hh, mm) {
  return `${isoDate(dateObj)} ${pad(hh)}:${pad(mm)}:00`;
}

/** Phân bố giờ nộp trong cửa sổ form (DAY 07:05–08:25 / NIGHT 19:05–20:25) */
function slotTime(day, useNight, index, count) {
  const start = useNight ? 19 * 60 + 5 : 7 * 60 + 5;
  const end = useNight ? 20 * 60 + 25 : 8 * 60 + 25;
  const span = end - start;
  const n = Math.max(count, 1);
  const offset = n === 1 ? 0 : Math.round((span * index) / (n - 1));
  const totalMins = start + Math.min(offset, span);
  return atTime(day, Math.floor(totalMins / 60), totalMins % 60);
}

function missTime(day, useNight, index) {
  // Vừa sau deadline: 08:31 / 20:31
  const base = useNight ? 20 * 60 + 31 : 8 * 60 + 31;
  const totalMins = base + (index % 4);
  return atTime(day, Math.floor(totalMins / 60), totalMins % 60);
}

/** Mỗi offset có profile riêng: ok / ng / rest(missing hoặc unchecked) */
const DAY_PROFILES = {
  [-5]: { ok: 8, ng: 1, useNight: true, label: "gần đủ OK" },
  [-4]: { ok: 3, ng: 4, useNight: false, label: "nhiều NG" },
  [-3]: { ok: 6, ng: 0, useNight: true, label: "không NG" },
  [-2]: { ok: 2, ng: 3, useNight: false, label: "yếu compliance" },
  [-1]: { ok: 9, ng: 2, useNight: true, label: "gần hoàn tất" },
  [0]: { ok: 5, ng: 2, useNight: true, label: "hôm nay 20:30" },
  [1]: { ok: 4, ng: 1, useNight: true, label: "mai" },
  [2]: { ok: 7, ng: 3, useNight: false, label: "nhiều NG ngày" },
  [3]: { ok: 1, ng: 2, useNight: true, label: "ít kiểm" },
  [4]: { ok: 10, ng: 0, useNight: false, label: "gần full OK" },
  [5]: { ok: 6, ng: 2, useNight: true, label: "+5 ngày" },
};

const NG_REASONS = [
  "{code} phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử.",
  "{code} đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến.",
  "{code} nhiệt độ vòng bi vượt ngưỡng an toàn.",
  "{code} mất tín hiệu encoder — dừng khẩn cấp.",
];

async function deleteRange(req, from, to) {
  await req().input("from", sql.Date, from).input("to", sql.Date, to).query(`
    DELETE mt FROM dbo.MessageTranslations mt
    INNER JOIN dbo.Messages m ON m.MessageId = mt.MessageId
    INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
    INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
    INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
    WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to;

    DELETE m FROM dbo.Messages m
    INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
    INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
    INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
    WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to;

    DELETE p FROM dbo.ConversationParticipants p
    INNER JOIN dbo.Conversations c ON c.ConversationId = p.ConversationId
    INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
    INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
    WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to;

    DELETE c FROM dbo.Conversations c
    INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
    INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
    WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to;

    DELETE ti FROM dbo.TaskIncidents ti
    INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
    WHERE dc.CheckDate >= @from AND dc.CheckDate <= @to;

    DELETE FROM dbo.DailyChecks WHERE CheckDate >= @from AND CheckDate <= @to;
  `);
}

async function insertCheck(req, row) {
  const r = await req()
    .input("date", sql.Date, row.date)
    .input("shiftId", sql.Int, row.shiftId)
    .input("machineId", sql.Int, row.machineId)
    .input("employeeId", sql.Int, row.employeeId)
    .input("checkedBy", sql.NVarChar(100), row.checkedBy)
    .input("status", sql.VarChar(10), row.status)
    .input("submittedAt", sql.DateTime, row.submittedAt)
    .query(`
      INSERT INTO dbo.DailyChecks
        (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, SubmittedAt)
      OUTPUT INSERTED.CheckId
      VALUES (@date, @shiftId, @machineId, @employeeId, @checkedBy, @status, @submittedAt)
    `);
  return r.recordset[0].CheckId;
}

async function insertNgIncident(req, { checkId, reason, incidentStatus, tabletUserId, adminId }) {
  const inc = await req()
    .input("checkId", sql.BigInt, checkId)
    .input("desc", sql.NVarChar(sql.MAX), reason)
    .input("img", sql.VarChar(500), "local://demo/ng.jpg")
    .input("st", sql.VarChar(20), incidentStatus)
    .query(`
      INSERT INTO dbo.TaskIncidents (CheckId, ErrorDescription, IncidentImageUrl, IncidentStatus)
      OUTPUT INSERTED.IncidentId
      VALUES (@checkId, @desc, @img, @st)
    `);
  const incidentId = inc.recordset[0].IncidentId;
  const conv = await req()
    .input("incidentId", sql.BigInt, incidentId)
    .query(`
      INSERT INTO dbo.Conversations (IncidentId, IsActive)
      OUTPUT INSERTED.ConversationId
      VALUES (@incidentId, 1)
    `);
  const conversationId = conv.recordset[0].ConversationId;
  for (const uid of [tabletUserId, adminId].filter(Boolean)) {
    await req()
      .input("cid", sql.BigInt, conversationId)
      .input("uid", sql.Int, uid)
      .query(
        `INSERT INTO dbo.ConversationParticipants (ConversationId, UserId) VALUES (@cid, @uid)`
      );
  }
}

async function main() {
  const pool = await getPool();
  const today = new Date();
  const from = isoDate(addDays(today, -5));
  const to = isoDate(addDays(today, 5));

  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const req = () => new sql.Request(tx);
    await deleteRange(req, from, to);

    const shifts = await req().query(
      `SELECT ShiftId, ShiftCode FROM dbo.Shifts WHERE ShiftCode IN ('DAY','NIGHT')`
    );
    const dayShiftId = shifts.recordset.find((s) => s.ShiftCode === "DAY")?.ShiftId;
    const nightShiftId = shifts.recordset.find((s) => s.ShiftCode === "NIGHT")?.ShiftId;
    if (!dayShiftId || !nightShiftId) throw new Error("Thiếu ca DAY/NIGHT");

    const users = await req().query(
      `SELECT Username, UserId FROM dbo.Users WHERE Username IN ('admin','tablet1','tablet3')`
    );
    const byUser = Object.fromEntries(users.recordset.map((u) => [u.Username, u.UserId]));

    const machines = await req().query(
      `SELECT MachineId, MachineCode FROM dbo.Machines ORDER BY MachineCode`
    );
    const codes = machines.recordset.map((m) => m.MachineCode);
    const byCode = Object.fromEntries(
      machines.recordset.map((m) => [m.MachineCode, m.MachineId])
    );
    const totalMachines = codes.length;

    const checkers = [
      { name: "Nguyễn Văn A", user: "tablet1" },
      { name: "Trần Văn B", user: "tablet3" },
      { name: "Lê Thị C", user: "tablet1" },
    ];

    for (let offset = -5; offset <= 5; offset++) {
      const profile = DAY_PROFILES[offset];
      const day = addDays(today, offset);
      const date = isoDate(day);
      const shiftId = profile.useNight ? nightShiftId : dayShiftId;

      // Xoay thứ tự máy theo ngày — set máy khác nhau mỗi ngày
      const rot = ((offset * 3) % totalMachines + totalMachines) % totalMachines;
      const ordered = [...codes.slice(rot), ...codes.slice(0, rot)];

      const okN = Math.min(profile.ok, totalMachines);
      const ngN = Math.min(profile.ng, totalMachines - okN);
      const restN = totalMachines - okN - ngN;
      const checkedCount = okN + ngN;

      const okCodes = ordered.slice(0, okN);
      const ngCodes = ordered.slice(okN, okN + ngN);
      const restCodes = ordered.slice(okN + ngN);

      for (let i = 0; i < okCodes.length; i++) {
        const checker = checkers[i % checkers.length];
        await insertCheck(req, {
          date,
          shiftId,
          machineId: byCode[okCodes[i]],
          employeeId: byUser[checker.user] || null,
          checkedBy: checker.name,
          status: "OK",
          submittedAt: slotTime(day, profile.useNight, i, checkedCount),
        });
      }

      for (let i = 0; i < ngCodes.length; i++) {
        const code = ngCodes[i];
        const checker = checkers[(i + 1) % checkers.length];
        const checkId = await insertCheck(req, {
          date,
          shiftId,
          machineId: byCode[code],
          employeeId: byUser[checker.user] || null,
          checkedBy: checker.name,
          status: "NG",
          submittedAt: slotTime(day, profile.useNight, okN + i, checkedCount),
        });
        await insertNgIncident(req, {
          checkId,
          reason: NG_REASONS[i % NG_REASONS.length].replaceAll("{code}", code),
          incidentStatus: i % 2 === 0 ? "pending" : "processing",
          tabletUserId: byUser[checker.user],
          adminId: byUser.admin,
        });
      }

      if (offset < 0) {
        for (let i = 0; i < restCodes.length; i++) {
          await insertCheck(req, {
            date,
            shiftId,
            machineId: byCode[restCodes[i]],
            employeeId: null,
            checkedBy: null,
            status: "MISSING",
            submittedAt: missTime(day, profile.useNight, i),
          });
        }
      }

      const restLabel = offset < 0 ? `MISSING=${restN}` : `unchecked=${restN}`;
      console.log(
        `${date} ${profile.useNight ? "NIGHT" : "DAY "} OK=${okN} NG=${ngN} ${restLabel} · ${profile.label}`
      );
    }

    await tx.commit();
    console.log(`Done. Range ${from} → ${to}`);
  } catch (err) {
    await tx.rollback();
    console.error(err);
    process.exit(1);
  } finally {
    await pool.close();
  }
}

main();
