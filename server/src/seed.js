import bcrypt from "bcryptjs";
import { getPool, sql } from "./db.js";

const DEMO_PASSWORD = "123456";

/** Gán tablet → bộ phận BP1..BP6 */
const tabletUsers = [
  { username: "admin", userType: "admin", zoneCode: null },
  { username: "tablet1", userType: "tablet", zoneCode: "BP1" },
  { username: "tablet2", userType: "tablet", zoneCode: "BP1" },
  { username: "tablet3", userType: "tablet", zoneCode: "BP2" },
  { username: "tablet4", userType: "tablet", zoneCode: "BP2" },
  { username: "tablet5", userType: "tablet", zoneCode: "BP3" },
  { username: "tablet6", userType: "tablet", zoneCode: "BP4" },
  { username: "tablet7", userType: "tablet", zoneCode: "BP5" },
  { username: "tablet8", userType: "tablet", zoneCode: "BP6" },
  { username: "tablet9", userType: "tablet", zoneCode: "BP1" },
  { username: "tablet10", userType: "tablet", zoneCode: "BP2" },
];

async function main() {
  const pool = await getPool();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  // Xóa assignment cũ rồi gán lại theo BP*
  await pool.request().query("DELETE FROM dbo.UserZoneAssignments");

  for (const u of tabletUsers) {
    const existing = await pool
      .request()
      .input("username", sql.NVarChar(50), u.username)
      .query("SELECT UserId FROM dbo.Users WHERE Username = @username");

    let userId;
    if (existing.recordset.length) {
      userId = existing.recordset[0].UserId;
      await pool
        .request()
        .input("userId", sql.Int, userId)
        .input("hash", sql.VarChar(255), hash)
        .input("userType", sql.VarChar(20), u.userType)
        .query(
          `UPDATE dbo.Users
           SET PasswordHash = @hash, UserType = @userType, IsActive = 1
           WHERE UserId = @userId`,
        );
      console.log(`updated user ${u.username}`);
    } else {
      const inserted = await pool
        .request()
        .input("username", sql.NVarChar(50), u.username)
        .input("hash", sql.VarChar(255), hash)
        .input("userType", sql.VarChar(20), u.userType)
        .query(
          `INSERT INTO dbo.Users (Username, PasswordHash, UserType, IsActive)
           OUTPUT INSERTED.UserId
           VALUES (@username, @hash, @userType, 1)`,
        );
      userId = inserted.recordset[0].UserId;
      console.log(`created user ${u.username}`);
    }

    if (u.zoneCode) {
      const zone = await pool
        .request()
        .input("code", sql.VarChar(20), u.zoneCode)
        .query("SELECT ZoneId FROM dbo.Zones WHERE ZoneCode = @code");
      if (!zone.recordset.length) {
        console.warn(`zone ${u.zoneCode} missing — skip assignment for ${u.username}`);
        continue;
      }
      const zoneId = zone.recordset[0].ZoneId;
      await pool
        .request()
        .input("userId", sql.Int, userId)
        .input("zoneId", sql.Int, zoneId)
        .query(
          `INSERT INTO dbo.UserZoneAssignments (UserId, ZoneId)
           VALUES (@userId, @zoneId)`,
        );
      console.log(`  assigned ${u.username} -> ${u.zoneCode}`);
    }
  }

  console.log("Seed users done. Demo password:", DEMO_PASSWORD);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
