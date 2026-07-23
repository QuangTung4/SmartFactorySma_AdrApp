/**
 * Cap nhat noi dung tieng Viet qua mssql (NVARCHAR) — tranh loi font sqlcmd.
 * Chay sau npm run seed.
 */
import { getPool, sql } from "./db.js";

const zones = Array.from({ length: 10 }, (_, i) => {
  const n = i + 1;
  return { code: `BP${n}`, name: `Bộ phận ${n}` };
});

const machines = Array.from({ length: 50 }, (_, i) => {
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
  }
  console.log("machines TB1–TB50 names updated");

  console.log("seed:vn done");
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
