/**
 * Seed: ceo / manager1-2 / worker1-5 / checker1 + 10 BP / 50 TB.
 * Legacy admin/tablet* bị inactive.
 */
import bcrypt from "bcryptjs";
import { getPool, sql } from "./db.js";

const DEMO_PASSWORD = "123456";

/** Mỗi worker: 2 BP liền kề, 10 máy (5/BP) — giữ layout demo cũ */
const WORKER_SCOPE = [
  { username: "worker1", zones: ["BP1", "BP2"], machines: ["TB1", "TB2", "TB3", "TB4", "TB5", "TB6", "TB7", "TB8", "TB9", "TB10"] },
  { username: "worker2", zones: ["BP3", "BP4"], machines: ["TB11", "TB12", "TB13", "TB14", "TB15", "TB16", "TB17", "TB18", "TB19", "TB20"] },
  { username: "worker3", zones: ["BP5", "BP6"], machines: ["TB21", "TB22", "TB23", "TB24", "TB25", "TB26", "TB27", "TB28", "TB29", "TB30"] },
  { username: "worker4", zones: ["BP7", "BP8"], machines: ["TB31", "TB32", "TB33", "TB34", "TB35", "TB36", "TB37", "TB38", "TB39", "TB40"] },
  { username: "worker5", zones: ["BP9", "BP10"], machines: ["TB41", "TB42", "TB43", "TB44", "TB45", "TB46", "TB47", "TB48", "TB49", "TB50"] },
];

const MANAGER_SCOPE = [
  { username: "manager1", zones: ["BP1", "BP2", "BP3", "BP4", "BP5"] },
  { username: "manager2", zones: ["BP6", "BP7", "BP8", "BP9", "BP10"] },
];

const LEGACY_INACTIVE = [
  "admin",
  "tablet1",
  "tablet2",
  "tablet3",
  "tablet4",
  "tablet5",
  "tablet6",
  "tablet7",
  "tablet8",
  "tablet9",
  "tablet10",
];

async function ensureMachineAssignmentsTable(pool) {
  const check = await pool.request().query(`
    SELECT OBJECT_ID(N'dbo.UserMachineAssignments', N'U') AS oid
  `);
  if (check.recordset[0]?.oid) return;
  throw new Error(
    "Thiếu bảng UserMachineAssignments. Chạy (Windows auth):\n" +
      "sqlcmd -S localhost -C -d SmartFactoryDB -E -i database/alter-user-machine-assignments.sql",
  );
}

async function wipeTransactional(pool) {
  await pool.request().query(`
    DELETE FROM dbo.MessageTranslations;
    DELETE FROM dbo.Messages;
    DELETE FROM dbo.ConversationParticipants;
    DELETE FROM dbo.Conversations;
    DELETE FROM dbo.TaskIncidents;
    DELETE FROM dbo.DailyChecks;
    DELETE FROM dbo.ShiftStatus;
    IF OBJECT_ID(N'dbo.UserMachineAssignments', N'U') IS NOT NULL
      DELETE FROM dbo.UserMachineAssignments;
    DELETE FROM dbo.UserZoneAssignments;
    DELETE FROM dbo.Machines;
    DELETE FROM dbo.Zones;
  `);
}

async function ensureShifts(pool) {
  await pool.request().query(`
    IF NOT EXISTS (SELECT 1 FROM dbo.Shifts WHERE ShiftCode = 'DAY')
      INSERT INTO dbo.Shifts (ShiftCode, ShiftName, WorkStartTime, WorkEndTime, FormOpenTime, FormDeadlineTime)
      VALUES ('DAY', N'Ca sáng', '08:00', '18:40', '07:00', '08:30');
    ELSE
      UPDATE dbo.Shifts SET
        ShiftName = N'Ca sáng',
        WorkStartTime = '08:00', WorkEndTime = '18:40',
        FormOpenTime = '07:00', FormDeadlineTime = '08:30'
      WHERE ShiftCode = 'DAY';

    IF NOT EXISTS (SELECT 1 FROM dbo.Shifts WHERE ShiftCode = 'NIGHT')
      INSERT INTO dbo.Shifts (ShiftCode, ShiftName, WorkStartTime, WorkEndTime, FormOpenTime, FormDeadlineTime)
      VALUES ('NIGHT', N'Ca đêm', '20:00', '05:30', '19:00', '20:30');
    ELSE
      UPDATE dbo.Shifts SET
        ShiftName = N'Ca đêm',
        WorkStartTime = '20:00', WorkEndTime = '05:30',
        FormOpenTime = '19:00', FormDeadlineTime = '20:30'
      WHERE ShiftCode = 'NIGHT';
  `);
}

async function insertZonesAndMachines(pool) {
  for (let i = 1; i <= 10; i++) {
    await pool
      .request()
      .input("code", sql.VarChar(20), `BP${i}`)
      .input("name", sql.NVarChar(100), `Bộ phận ${i}`)
      .query(`INSERT INTO dbo.Zones (ZoneCode, ZoneName) VALUES (@code, @name)`);
  }

  for (let i = 1; i <= 50; i++) {
    const zoneIndex = Math.ceil(i / 5); // TB1-5→BP1 … TB46-50→BP10
    const status = i % 17 === 0 ? "error" : "normal";
    await pool
      .request()
      .input("code", sql.VarChar(50), `TB${i}`)
      .input("name", sql.NVarChar(100), `Thiết bị ${i}`)
      .input("zcode", sql.VarChar(20), `BP${zoneIndex}`)
      .input("status", sql.VarChar(20), status)
      .query(`
        INSERT INTO dbo.Machines (MachineCode, MachineName, ZoneId, CurrentStatus)
        SELECT @code, @name, z.ZoneId, @status
        FROM dbo.Zones z WHERE z.ZoneCode = @zcode
      `);
  }
  console.log("zones BP1–BP10, machines TB1–TB50");
}

async function upsertUser(pool, username, userType, hash, isActive) {
  const existing = await pool
    .request()
    .input("username", sql.NVarChar(50), username)
    .query("SELECT UserId FROM dbo.Users WHERE Username = @username");

  if (existing.recordset.length) {
    const userId = existing.recordset[0].UserId;
    await pool
      .request()
      .input("userId", sql.Int, userId)
      .input("hash", sql.VarChar(255), hash)
      .input("userType", sql.VarChar(20), userType)
      .input("active", sql.Bit, isActive ? 1 : 0)
      .query(
        `UPDATE dbo.Users
         SET PasswordHash = @hash, UserType = @userType, IsActive = @active
         WHERE UserId = @userId`,
      );
    console.log(`updated user ${username} (active=${isActive})`);
    return userId;
  }

  const inserted = await pool
    .request()
    .input("username", sql.NVarChar(50), username)
    .input("hash", sql.VarChar(255), hash)
    .input("userType", sql.VarChar(20), userType)
    .input("active", sql.Bit, isActive ? 1 : 0)
    .query(
      `INSERT INTO dbo.Users (Username, PasswordHash, UserType, IsActive)
       OUTPUT INSERTED.UserId
       VALUES (@username, @hash, @userType, @active)`,
    );
  console.log(`created user ${username} (active=${isActive})`);
  return inserted.recordset[0].UserId;
}

async function assignScope(pool, userId, username, zones, machines) {
  for (const zoneCode of zones) {
    const zone = await pool
      .request()
      .input("code", sql.VarChar(20), zoneCode)
      .query("SELECT ZoneId FROM dbo.Zones WHERE ZoneCode = @code");
    if (!zone.recordset.length) {
      console.warn(`zone ${zoneCode} missing`);
      continue;
    }
    await pool
      .request()
      .input("userId", sql.Int, userId)
      .input("zoneId", sql.Int, zone.recordset[0].ZoneId)
      .query(
        `INSERT INTO dbo.UserZoneAssignments (UserId, ZoneId) VALUES (@userId, @zoneId)`,
      );
  }

  for (const machineCode of machines) {
    const m = await pool
      .request()
      .input("code", sql.VarChar(50), machineCode)
      .query("SELECT MachineId FROM dbo.Machines WHERE MachineCode = @code");
    if (!m.recordset.length) {
      console.warn(`machine ${machineCode} missing`);
      continue;
    }
    await pool
      .request()
      .input("userId", sql.Int, userId)
      .input("machineId", sql.Int, m.recordset[0].MachineId)
      .query(
        `INSERT INTO dbo.UserMachineAssignments (UserId, MachineId) VALUES (@userId, @machineId)`,
      );
  }
  console.log(
    machines.length
      ? `  ${username} -> ${zones.join(",")} / ${machines[0]}…${machines[machines.length - 1]}`
      : `  ${username} -> zones ${zones.join(",")}`,
  );
}

async function seedTodayDemo(pool) {
  const dayShift = await pool
    .request()
    .query(`SELECT ShiftId FROM dbo.Shifts WHERE ShiftCode = 'DAY'`);
  const dayShiftId = dayShift.recordset[0]?.ShiftId;
  if (!dayShiftId) return;

  const ceo = await pool
    .request()
    .query(`SELECT TOP 1 UserId FROM dbo.Users WHERE Username = 'ceo'`);
  const w1 = await pool
    .request()
    .query(`SELECT TOP 1 UserId FROM dbo.Users WHERE Username = 'worker1'`);
  const w2 = await pool
    .request()
    .query(`SELECT TOP 1 UserId FROM dbo.Users WHERE Username = 'worker2'`);
  const ceoId = ceo.recordset[0]?.UserId;
  const w1Id = w1.recordset[0]?.UserId;
  const w2Id = w2.recordset[0]?.UserId;

  await pool
    .request()
    .input("shiftId", sql.Int, dayShiftId)
    .query(`
      DECLARE @Today DATE = CONVERT(date, GETDATE());
      IF NOT EXISTS (SELECT 1 FROM dbo.ShiftStatus WHERE LogDate = @Today AND ShiftId = @shiftId)
        INSERT INTO dbo.ShiftStatus (LogDate, ShiftId, IsFormEnabled, LockedAt)
        VALUES (@Today, @shiftId, 1, NULL);
    `);

  const samples = [
    { code: "TB1", userId: w1Id, checkedBy: "Nguyễn Văn A", status: "OK" },
    { code: "TB2", userId: w1Id, checkedBy: "Nguyễn Văn A", status: "NG", reason: "TB2 phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử." },
    { code: "TB11", userId: w2Id, checkedBy: "Trần Văn B", status: "OK" },
    { code: "TB12", userId: w2Id, checkedBy: "Trần Văn B", status: "NG", reason: "TB12 đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến." },
    { code: "TB3", userId: null, checkedBy: null, status: "MISSING" },
  ];

  for (const s of samples) {
    const m = await pool
      .request()
      .input("code", sql.VarChar(50), s.code)
      .query("SELECT MachineId FROM dbo.Machines WHERE MachineCode = @code");
    const machineId = m.recordset[0]?.MachineId;
    if (!machineId) continue;

    const ins = await pool
      .request()
      .input("shiftId", sql.Int, dayShiftId)
      .input("machineId", sql.Int, machineId)
      .input("employeeId", sql.Int, s.userId)
      .input("checkedBy", sql.NVarChar(100), s.checkedBy)
      .input("status", sql.VarChar(10), s.status)
      .query(`
        INSERT INTO dbo.DailyChecks
          (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, CheckPass, SubmittedAt)
        OUTPUT INSERTED.CheckId
        VALUES (CONVERT(date, GETDATE()), @shiftId, @machineId, @employeeId, @checkedBy, @status, 'worker', DATEADD(MINUTE, -30, GETDATE()))
      `);
    const checkId = ins.recordset[0].CheckId;

    if (s.status === "NG" && s.reason && s.userId) {
      const inc = await pool
        .request()
        .input("checkId", sql.BigInt, checkId)
        .input("desc", sql.NVarChar(sql.MAX), s.reason)
        .query(`
          INSERT INTO dbo.TaskIncidents (CheckId, ErrorDescription, IncidentImageUrl, IncidentStatus)
          OUTPUT INSERTED.IncidentId
          VALUES (@checkId, @desc, 'local://demo/ng.jpg', 'pending')
        `);
      const incidentId = inc.recordset[0].IncidentId;
      const conv = await pool
        .request()
        .input("incidentId", sql.BigInt, incidentId)
        .query(`
          INSERT INTO dbo.Conversations (IncidentId, IsActive, ConversationKind)
          OUTPUT INSERTED.ConversationId
          VALUES (@incidentId, 1, 'incident')
        `);
      const cid = conv.recordset[0].ConversationId;
      // Worker incident chat: worker + manager of zone (manager1 for BP1-5 demos); not CEO
      const manager = await pool
        .request()
        .query(`SELECT TOP 1 UserId FROM dbo.Users WHERE Username = 'manager1' AND IsActive = 1`);
      const managerId = manager.recordset[0]?.UserId;
      for (const uid of [s.userId, managerId].filter(Boolean)) {
        await pool
          .request()
          .input("cid", sql.BigInt, cid)
          .input("uid", sql.Int, uid)
          .query(
            `INSERT INTO dbo.ConversationParticipants (ConversationId, UserId) VALUES (@cid, @uid)`,
          );
      }
      await pool
        .request()
        .input("cid", sql.BigInt, cid)
        .input("uid", sql.Int, s.userId)
        .input("text", sql.NVarChar(sql.MAX), s.reason)
        .query(`
          INSERT INTO dbo.Messages (ConversationId, SenderId, MessageText, MessageType, CreatedAt)
          VALUES (@cid, @uid, @text, 'text', DATEADD(MINUTE, -28, GETDATE()))
        `);
    }
  }
  console.log("today demo checks seeded");
}

async function main() {
  const pool = await getPool();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  await ensureMachineAssignmentsTable(pool);
  await wipeTransactional(pool);
  await ensureShifts(pool);
  await insertZonesAndMachines(pool);

  await upsertUser(pool, "ceo", "ceo", hash, true);
  await upsertUser(pool, "checker1", "checker", hash, true);

  for (const scope of MANAGER_SCOPE) {
    const userId = await upsertUser(pool, scope.username, "manager", hash, true);
    await assignScope(pool, userId, scope.username, scope.zones, []);
  }

  for (const scope of WORKER_SCOPE) {
    const userId = await upsertUser(pool, scope.username, "worker", hash, true);
    await assignScope(pool, userId, scope.username, scope.zones, scope.machines);
  }

  for (const username of LEGACY_INACTIVE) {
    const type = username === "admin" ? "ceo" : "worker";
    await upsertUser(pool, username, type, hash, false);
  }

  await seedTodayDemo(pool);

  console.log("Seed layout done. Demo password:", DEMO_PASSWORD);
  console.log("Active: ceo, manager1-2, worker1-5, checker1");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
