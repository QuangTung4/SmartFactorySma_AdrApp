/**
 * Cap nhat noi dung tieng Viet qua mssql (NVARCHAR) — tranh loi font sqlcmd.
 * Chay sau seed-demo.sql + seed users.
 */
import { getPool, sql } from "./db.js";

const zones = [
  { code: "BP1", name: "Bộ phận 1" },
  { code: "BP2", name: "Bộ phận 2" },
  { code: "BP3", name: "Bộ phận 3" },
  { code: "BP4", name: "Bộ phận 4" },
  { code: "BP5", name: "Bộ phận 5" },
  { code: "BP6", name: "Bộ phận 6" },
];

const machines = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  return { code: `TB${n}`, name: `Thiết bị ${n}` };
});

async function main() {
  const pool = await getPool();

  await pool
    .request()
    .input("day", sql.NVarChar(50), "Ca sáng")
    .query(`UPDATE dbo.Shifts SET ShiftName = @day WHERE ShiftCode = 'DAY'`);
  await pool
    .request()
    .input("night", sql.NVarChar(50), "Ca đêm")
    .query(`UPDATE dbo.Shifts SET ShiftName = @night WHERE ShiftCode = 'NIGHT'`);

  for (const z of zones) {
    await pool
      .request()
      .input("code", sql.VarChar(20), z.code)
      .input("name", sql.NVarChar(100), z.name)
      .query(`UPDATE dbo.Zones SET ZoneName = @name WHERE ZoneCode = @code`);
    console.log(`zone ${z.code} -> ${z.name}`);
  }

  for (const m of machines) {
    await pool
      .request()
      .input("code", sql.VarChar(50), m.code)
      .input("name", sql.NVarChar(100), m.name)
      .query(`UPDATE dbo.Machines SET MachineName = @name WHERE MachineCode = @code`);
    console.log(`machine ${m.code} -> ${m.name}`);
  }

  // CheckedBy
  await pool
    .request()
    .input("a", sql.NVarChar(100), "Nguyễn Văn A")
    .query(
      `UPDATE dbo.DailyChecks SET CheckedBy = @a
       WHERE MachineId IN (SELECT MachineId FROM dbo.Machines WHERE MachineCode IN ('TB1','TB2'))`,
    );
  await pool
    .request()
    .input("b", sql.NVarChar(100), "Trần Văn B")
    .query(
      `UPDATE dbo.DailyChecks SET CheckedBy = @b
       WHERE MachineId IN (SELECT MachineId FROM dbo.Machines WHERE MachineCode IN ('TB3','TB4'))`,
    );

  // Incidents
  await pool
    .request()
    .input("d2", sql.NVarChar(sql.MAX), "TB2 phát hiện tiếng ồn bất thường / rung mạnh khi chạy thử.")
    .query(
      `UPDATE ti SET ErrorDescription = @d2
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE m.MachineCode = 'TB2'`,
    );
  await pool
    .request()
    .input("d4", sql.NVarChar(sql.MAX), "TB4 đèn báo lỗi HMI nhấp nháy đỏ — nghi ngờ cảm biến.")
    .query(
      `UPDATE ti SET ErrorDescription = @d4
       FROM dbo.TaskIncidents ti
       INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
       INNER JOIN dbo.Machines m ON m.MachineId = dc.MachineId
       WHERE m.MachineCode = 'TB4'`,
    );

  // Messages — cap nhat theo thu tu CreatedAt trong tung conversation
  const msgs = await pool.request().query(
    `SELECT m.MessageId, mc.MachineCode, m.MessageText, u.UserType
     FROM dbo.Messages m
     INNER JOIN dbo.Conversations c ON c.ConversationId = m.ConversationId
     INNER JOIN dbo.TaskIncidents ti ON ti.IncidentId = c.IncidentId
     INNER JOIN dbo.DailyChecks dc ON dc.CheckId = ti.CheckId
     INNER JOIN dbo.Machines mc ON mc.MachineId = dc.MachineId
     INNER JOIN dbo.Users u ON u.UserId = m.SenderId
     ORDER BY m.CreatedAt`,
  );

  for (const row of msgs.recordset) {
    let text = row.MessageText;
    if (row.MachineCode === "TB2" && row.UserType === "tablet") {
      text = "TB2 có tiếng kêu lạ ở vòng bi, đã dừng máy.";
    } else if (row.MachineCode === "TB2" && row.UserType === "admin") {
      text = "Kiểm tra vòng bi số 2 và chụp thêm ảnh mặt bích.";
    } else if (row.MachineCode === "TB4" && row.UserType === "tablet") {
      text = "TB4 HMI báo lỗi cảm biến — đang chờ chỉ thị.";
    } else if (row.MachineCode === "TB4" && row.UserType === "admin") {
      text = "Reset cảm biến, nếu còn lỗi thì đổi module I/O.";
    } else if (row.MessageText && /sua xong|SUA XONG|SỬA XONG/i.test(row.MessageText)) {
      text = "Quản lý đã xác nhận SỬA XONG. Phòng chat đã khóa.";
    }
    await pool
      .request()
      .input("id", sql.BigInt, row.MessageId)
      .input("text", sql.NVarChar(sql.MAX), text)
      .query(`UPDATE dbo.Messages SET MessageText = @text WHERE MessageId = @id`);
  }

  const check = await pool.request().query(
    `SELECT ZoneCode, ZoneName FROM dbo.Zones ORDER BY ZoneCode;
     SELECT TOP 3 MachineCode, MachineName FROM dbo.Machines ORDER BY MachineId;
     SELECT TOP 1 ErrorDescription FROM dbo.TaskIncidents;`,
  );
  console.log("Zones:", check.recordsets[0]);
  console.log("Machines sample:", check.recordsets[1]);
  console.log("Incident sample:", check.recordsets[2]?.[0]);
  console.log("Vietnamese NVARCHAR text updated.");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
