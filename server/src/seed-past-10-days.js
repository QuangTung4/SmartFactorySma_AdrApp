/**
 * Seed dữ liệu demo 14 ngày (hôm nay −13 … hôm nay).
 * Mỗi ngày có profile OK/NG/MISSING + ca + bộ phận “nóng” khác nhau
 * để dashboard / báo cáo nhìn dễ phân biệt khi đổi ngày.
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
  const base = useNight ? 20 * 60 + 31 : 8 * 60 + 31;
  const totalMins = base + (index % 4);
  return atTime(day, Math.floor(totalMins / 60), totalMins % 60);
}

/**
 * Profile riêng mỗi offset (−13 … 0).
 * hotZones: bộ phận ưu tiên xếp NG/MISSING trước — mỗi ngày khác nhau.
 */
const DAY_PROFILES = {
  [-13]: {
    ok: 46,
    ng: 0,
    useNight: false,
    hotZones: ["BP10"],
    label: "gần perfect ca ngày",
  },
  [-12]: {
    ok: 8,
    ng: 20,
    useNight: true,
    hotZones: ["BP1", "BP2"],
    label: "ca đêm nhiều NG · BP1-2",
  },
  [-11]: {
    ok: 35,
    ng: 4,
    useNight: false,
    hotZones: ["BP3"],
    label: "ổn · NG BP3",
  },
  [-10]: {
    ok: 16,
    ng: 0,
    useNight: true,
    hotZones: ["BP4", "BP5", "BP6"],
    label: "nhiều MISSING ca đêm",
  },
  [-9]: {
    ok: 5,
    ng: 16,
    useNight: false,
    hotZones: ["BP5", "BP7"],
    label: "compliance thấp · BP5-7",
  },
  [-8]: {
    ok: 42,
    ng: 6,
    useNight: false,
    hotZones: ["BP2"],
    label: "gần full · NG BP2",
  },
  [-7]: {
    ok: 22,
    ng: 12,
    useNight: true,
    hotZones: ["BP1", "BP10"],
    label: "trung bình ca đêm",
  },
  [-6]: {
    ok: 38,
    ng: 0,
    useNight: false,
    hotZones: ["BP8"],
    label: "không NG · thiếu BP8",
  },
  [-5]: {
    ok: 12,
    ng: 24,
    useNight: true,
    hotZones: ["BP3", "BP4"],
    label: "spike NG ca đêm",
  },
  [-4]: {
    ok: 30,
    ng: 4,
    useNight: false,
    hotZones: ["BP1"],
    label: "ổn định · NG BP1",
  },
  [-3]: {
    ok: 0,
    ng: 12,
    useNight: true,
    hotZones: ["BP2", "BP3", "BP5"],
    label: "0 OK · chỉ NG/MISSING",
  },
  [-2]: {
    ok: 50,
    ng: 0,
    useNight: false,
    hotZones: [],
    label: "full OK ca ngày",
  },
  [-1]: {
    ok: 24,
    ng: 16,
    useNight: true,
    hotZones: ["BP9", "BP10"],
    label: "hôm qua · NG cuối dây chuyền",
  },
  [0]: {
    ok: 20,
    ng: 12,
    useNight: false,
    hotZones: ["BP1", "BP3"],
    label: "hôm nay · BP1+BP3 nóng",
  },
};

const NG_REASONS = [
  "{code} phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử.",
  "{code} đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến.",
  "{code} nhiệt độ vòng bi vượt ngưỡng an toàn.",
  "{code} mất tín hiệu encoder — dừng khẩn cấp.",
  "{code} áp suất khí nén thấp hơn ngưỡng vận hành.",
  "{code} dầu bôi trơn dưới mức tối thiểu.",
  "{code} belt truyền bị lệch — đã dừng để kiểm tra.",
];

const INCIDENT_STATUSES = ["pending", "processing", "resolved"];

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
    DELETE FROM dbo.ShiftStatus WHERE LogDate >= @from AND LogDate <= @to;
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

async function insertNgIncident(req, { checkId, reason, incidentStatus, tabletUserId, adminId, day, msgOffset }) {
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
  const isActive = incidentStatus !== "resolved" ? 1 : 0;
  const conv = await req()
    .input("incidentId", sql.BigInt, incidentId)
    .input("active", sql.Bit, isActive)
    .query(`
      INSERT INTO dbo.Conversations (IncidentId, IsActive)
      OUTPUT INSERTED.ConversationId
      VALUES (@incidentId, @active)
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

  if (tabletUserId) {
    await req()
      .input("cid", sql.BigInt, conversationId)
      .input("uid", sql.Int, tabletUserId)
      .input("text", sql.NVarChar(sql.MAX), reason)
      .input("at", sql.DateTime, atTime(day, 8 + (msgOffset % 2), 10 + msgOffset))
      .query(`
        INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, CreatedAt)
        VALUES (@cid, @uid, @text, 'text', @at)
      `);
  }
  if (adminId) {
    await req()
      .input("cid", sql.BigInt, conversationId)
      .input("uid", sql.Int, adminId)
      .input(
        "text",
        sql.NVarChar(sql.MAX),
        incidentStatus === "resolved"
          ? "Đã xác nhận sửa xong — khóa hội thoại."
          : "Kiểm tra lại và báo cáo tiến độ sửa chữa."
      )
      .input("at", sql.DateTime, atTime(day, 9 + (msgOffset % 2), 20 + msgOffset))
      .query(`
        INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, CreatedAt)
        VALUES (@cid, @uid, @text, 'text', @at)
      `);
  }

  if (incidentStatus === "resolved") {
    await req()
      .input("id", sql.BigInt, incidentId)
      .input("at", sql.DateTime, atTime(day, 11, 30 + msgOffset))
      .query(`UPDATE dbo.TaskIncidents SET ResolvedAt = @at WHERE IncidentId = @id`);
  }
}

/** Ưu tiên máy thuộc hotZones lên đầu danh sách (để NG/MISSING dồn vào khu đó). */
function orderMachines(machines, hotZones, rot) {
  const hot = new Set(hotZones || []);
  const hotList = machines.filter((m) => hot.has(m.zoneCode));
  const coldList = machines.filter((m) => !hot.has(m.zoneCode));
  const merged = [...hotList, ...coldList];
  const n = merged.length;
  const r = ((rot % n) + n) % n;
  return [...merged.slice(r), ...merged.slice(0, r)];
}

async function main() {
  const pool = await getPool();
  const today = new Date();
  const from = isoDate(addDays(today, -13));
  const to = isoDate(today);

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
      `SELECT Username, UserId FROM dbo.Users
       WHERE Username IN ('admin','tablet1','tablet2','tablet3','tablet4','tablet5')`
    );
    const byUser = Object.fromEntries(users.recordset.map((u) => [u.Username, u.UserId]));

    const ownerRs = await req().query(`
      SELECT uma.MachineId, u.Username
      FROM dbo.UserMachineAssignments uma
      INNER JOIN dbo.Users u ON u.UserId = uma.UserId
    `);
    const ownerByMachine = Object.fromEntries(
      ownerRs.recordset.map((r) => [r.MachineId, r.Username]),
    );

    const machinesRs = await req().query(`
      SELECT m.MachineId, m.MachineCode, z.ZoneCode
      FROM dbo.Machines m
      INNER JOIN dbo.Zones z ON z.ZoneId = m.ZoneId
      ORDER BY m.MachineCode
    `);
    const machines = machinesRs.recordset.map((m) => ({
      machineId: m.MachineId,
      code: m.MachineCode,
      zoneCode: m.ZoneCode,
    }));
    const totalMachines = machines.length;
    if (!totalMachines) throw new Error("Chưa có Machines — chạy npm run seed trước");

    const checkerNames = {
      tablet1: "Nguyễn Văn A",
      tablet2: "Trần Văn B",
      tablet3: "Lê Thị C",
      tablet4: "Phạm Minh D",
      tablet5: "Hoàng Thu E",
    };

    for (let offset = -13; offset <= 0; offset++) {
      const profile = DAY_PROFILES[offset];
      if (!profile) continue;
      const day = addDays(today, offset);
      const date = isoDate(day);
      const shiftId = profile.useNight ? nightShiftId : dayShiftId;

      const lockedAt = profile.useNight ? atTime(day, 20, 31) : atTime(day, 8, 31);
      const formOpen = offset === 0 ? 1 : 0;
      await req()
        .input("logDate", sql.Date, date)
        .input("shiftId", sql.Int, shiftId)
        .input("open", sql.Bit, formOpen)
        .input("lockedAt", sql.DateTime, formOpen ? null : lockedAt)
        .query(`
          INSERT INTO dbo.ShiftStatus (LogDate, ShiftId, IsFormEnabled, LockedAt)
          VALUES (@logDate, @shiftId, @open, @lockedAt)
        `);

      const ordered = orderMachines(machines, profile.hotZones, Math.abs(offset) * 2);
      const okN = Math.min(profile.ok, totalMachines);
      const ngN = Math.min(profile.ng, totalMachines - okN);
      const restN = totalMachines - okN - ngN;
      const checkedCount = Math.max(okN + ngN, 1);

      // NG/MISSING lấy từ đầu danh sách (đã ưu tiên hotZones); OK lấy phần còn lại
      const problemPool = ordered.slice(0, ngN + restN);
      const ngMachines = problemPool.slice(0, ngN);
      const missMachines = problemPool.slice(ngN);
      const taken = new Set([...ngMachines, ...missMachines].map((m) => m.machineId));
      const okMachines = ordered.filter((m) => !taken.has(m.machineId));

      for (let i = 0; i < okMachines.length; i++) {
        const m = okMachines[i];
        const owner = ownerByMachine[m.machineId] || "tablet1";
        await insertCheck(req, {
          date,
          shiftId,
          machineId: m.machineId,
          employeeId: byUser[owner] || null,
          checkedBy: checkerNames[owner] || owner,
          status: "OK",
          submittedAt: slotTime(day, profile.useNight, i, checkedCount),
        });
      }

      for (let i = 0; i < ngMachines.length; i++) {
        const m = ngMachines[i];
        const owner = ownerByMachine[m.machineId] || "tablet1";
        const checkId = await insertCheck(req, {
          date,
          shiftId,
          machineId: m.machineId,
          employeeId: byUser[owner] || null,
          checkedBy: checkerNames[owner] || owner,
          status: "NG",
          submittedAt: slotTime(day, profile.useNight, okN + i, checkedCount),
        });
        await insertNgIncident(req, {
          checkId,
          reason: NG_REASONS[(Math.abs(offset) + i) % NG_REASONS.length].replaceAll(
            "{code}",
            m.code
          ),
          incidentStatus: INCIDENT_STATUSES[(Math.abs(offset) + i) % INCIDENT_STATUSES.length],
          tabletUserId: byUser[owner],
          adminId: byUser.admin,
          day,
          msgOffset: i,
        });
      }

      for (let i = 0; i < missMachines.length; i++) {
        await insertCheck(req, {
          date,
          shiftId,
          machineId: missMachines[i].machineId,
          employeeId: null,
          checkedBy: null,
          status: "MISSING",
          submittedAt: missTime(day, profile.useNight, i),
        });
      }

      const hot = (profile.hotZones || []).join(",") || "—";
      console.log(
        `${date} ${profile.useNight ? "NIGHT" : "DAY  "} OK=${okN} NG=${ngN} MISSING=${restN} hot=[${hot}] · ${profile.label}`
      );
    }

    await tx.commit();
    console.log(`Done. Seeded distinct days: ${from} → ${to}`);
  } catch (err) {
    await tx.rollback();
    console.error(err);
    process.exit(1);
  } finally {
    await pool.close();
  }
}

main();
