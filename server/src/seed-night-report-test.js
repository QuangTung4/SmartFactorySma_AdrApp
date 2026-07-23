/**
 * Seed ca đêm hôm nay để test báo cáo 20:30:
 * - OK: TB1, TB3, TB5, TB6, TB11
 * - NG: TB2, TB4 (có lý do sự cố)
 * - Chưa kiểm: TB7, TB8, TB9, TB10, TB12
 */
import { getPool, sql } from "./db.js";

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function main() {
  const pool = await getPool();
  const date = todayIso();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const req = () => new sql.Request(tx);

    await req().input("date", sql.Date, date).query(`
      DELETE mt FROM dbo.MessageTranslations mt
      INNER JOIN dbo.Messages m ON m.MessageId = mt.MessageId
      INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
      INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
      INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
      WHERE dc.CheckDate = @date;

      DELETE m FROM dbo.Messages m
      INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
      INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
      INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
      WHERE dc.CheckDate = @date;

      DELETE p FROM dbo.ConversationParticipants p
      INNER JOIN dbo.Conversations c ON c.ConversationId = p.ConversationId
      INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
      INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
      WHERE dc.CheckDate = @date;

      DELETE c FROM dbo.Conversations c
      INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
      INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
      WHERE dc.CheckDate = @date;

      DELETE ti FROM dbo.TaskIncidents ti
      INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
      WHERE dc.CheckDate = @date;

      DELETE FROM dbo.DailyChecks WHERE CheckDate = @date;
    `);

    const shiftR = await req().query(
      `SELECT ShiftId FROM dbo.Shifts WHERE ShiftCode = 'NIGHT'`
    );
    const nightId = shiftR.recordset[0]?.ShiftId;
    if (!nightId) throw new Error("Không tìm thấy ca NIGHT");

    const users = await req().query(`
      SELECT Username, UserId FROM dbo.Users
      WHERE Username IN ('admin','tablet1','tablet3')
    `);
    const byUser = Object.fromEntries(users.recordset.map((u) => [u.Username, u.UserId]));

    const machines = await req().query(
      `SELECT MachineId, MachineCode FROM dbo.Machines`
    );
    const byCode = Object.fromEntries(
      machines.recordset.map((m) => [m.MachineCode, m.MachineId])
    );

    const okList = ["TB1", "TB3", "TB5", "TB6", "TB11"];
    const ngList = [
      {
        code: "TB2",
        by: "Nguyễn Văn A",
        user: "tablet1",
        reason: "TB2 phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử.",
        status: "pending",
      },
      {
        code: "TB4",
        by: "Trần Văn B",
        user: "tablet3",
        reason: "TB4 đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến.",
        status: "processing",
      },
    ];

    for (const code of okList) {
      const mid = byCode[code];
      if (!mid) continue;
      await req()
        .input("date", sql.Date, date)
        .input("shiftId", sql.Int, nightId)
        .input("machineId", sql.Int, mid)
        .input("employeeId", sql.Int, byUser.tablet1 || null)
        .input("checkedBy", sql.NVarChar(100), "Nguyễn Văn A")
        .query(`
          INSERT INTO dbo.DailyChecks
            (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, SubmittedAt)
          VALUES (@date, @shiftId, @machineId, @employeeId, @checkedBy, 'OK', DATEADD(MINUTE, -20, GETDATE()))
        `);
      await req()
        .input("machineId", sql.Int, mid)
        .query(`UPDATE dbo.Machines SET CurrentStatus = 'normal' WHERE MachineId = @machineId`);
    }

    for (const ng of ngList) {
      const mid = byCode[ng.code];
      if (!mid) continue;
      const ins = await req()
        .input("date", sql.Date, date)
        .input("shiftId", sql.Int, nightId)
        .input("machineId", sql.Int, mid)
        .input("employeeId", sql.Int, byUser[ng.user] || null)
        .input("checkedBy", sql.NVarChar(100), ng.by)
        .query(`
          INSERT INTO dbo.DailyChecks
            (CheckDate, ShiftId, MachineId, EmployeeId, CheckedBy, CheckStatus, SubmittedAt)
          OUTPUT INSERTED.CheckId
          VALUES (@date, @shiftId, @machineId, @employeeId, @checkedBy, 'NG', DATEADD(MINUTE, -15, GETDATE()))
        `);
      const checkId = ins.recordset[0].CheckId;

      const inc = await req()
        .input("checkId", sql.BigInt, checkId)
        .input("desc", sql.NVarChar(sql.MAX), ng.reason)
        .input("img", sql.VarChar(500), `local://demo/${ng.code.toLowerCase()}-ng.jpg`)
        .input("st", sql.VarChar(20), ng.status)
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

      for (const uid of [byUser[ng.user], byUser.admin].filter(Boolean)) {
        await req()
          .input("cid", sql.BigInt, conversationId)
          .input("uid", sql.Int, uid)
          .query(
            `INSERT INTO dbo.ConversationParticipants (ConversationId, UserId) VALUES (@cid, @uid)`
          );
      }

      await req()
        .input("machineId", sql.Int, mid)
        .query(`UPDATE dbo.Machines SET CurrentStatus = 'error' WHERE MachineId = @machineId`);
    }

    await tx.commit();
    console.log(`Seed night report OK for ${date}`);
    console.log("OK : TB1, TB3, TB5, TB6, TB11");
    console.log("NG : TB2, TB4");
    console.log("Unchecked: TB7, TB8, TB9, TB10, TB12");
  } catch (err) {
    await tx.rollback();
    console.error(err);
    process.exit(1);
  } finally {
    await pool.close();
  }
}

main();
