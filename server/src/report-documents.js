/**
 * ReportDocuments: PDF library metadata + disk storage under uploads/reports.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import { getPool, sql } from "./db.js";
import { normalizeUserType, USER_TYPES } from "./roles.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const reportsUploadDir = path.join(__dirname, "..", "uploads", "reports");

let tableReady = false;
let tableFailed = false;

export async function ensureReportDocumentsTable() {
  if (tableReady) return true;
  if (tableFailed) return false;
  try {
    fs.mkdirSync(reportsUploadDir, { recursive: true });
    const pool = await getPool();
    // Prefer probe first — app login often lacks CREATE TABLE.
    const probe = await pool.request().query(`
      SELECT CASE WHEN EXISTS (
        SELECT 1 FROM sys.tables WHERE name = 'ReportDocuments'
      ) THEN 1 ELSE 0 END AS ok
    `);
    if (probe.recordset[0]?.ok) {
      tableReady = true;
      return true;
    }
    await pool.request().query(`
      CREATE TABLE dbo.ReportDocuments (
        DocumentId BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReportDocuments PRIMARY KEY,
        FileName NVARCHAR(260) NOT NULL,
        StoragePath NVARCHAR(500) NOT NULL,
        ContentType NVARCHAR(100) NOT NULL CONSTRAINT DF_ReportDocuments_ContentType DEFAULT ('application/pdf'),
        ByteSize INT NOT NULL CONSTRAINT DF_ReportDocuments_ByteSize DEFAULT (0),
        Checksum VARCHAR(64) NULL,
        OwnerUserId INT NOT NULL,
        Direction VARCHAR(20) NOT NULL,
        FromUserId INT NULL,
        ToUserId INT NULL,
        FromUserType VARCHAR(20) NULL,
        ToUserType VARCHAR(20) NULL,
        PeriodKind VARCHAR(20) NULL,
        PeriodLabel NVARCHAR(100) NULL,
        DateFrom DATE NULL,
        DateTo DATE NULL,
        ShiftCode VARCHAR(20) NULL,
        ZoneCodes NVARCHAR(200) NULL,
        Source VARCHAR(40) NOT NULL CONSTRAINT DF_ReportDocuments_Source DEFAULT ('manager_report'),
        CreatedAt DATETIME NOT NULL CONSTRAINT DF_ReportDocuments_CreatedAt DEFAULT (GETDATE())
      );
      CREATE INDEX IX_ReportDocuments_Owner ON dbo.ReportDocuments (OwnerUserId, CreatedAt DESC);
    `);
    tableReady = true;
    return true;
  } catch (err) {
    // CREATE may fail for app user even when table already exists under another session.
    try {
      const pool = await getPool();
      await pool.request().query(`SELECT TOP 1 DocumentId FROM dbo.ReportDocuments`);
      tableReady = true;
      tableFailed = false;
      return true;
    } catch {
      tableFailed = true;
      console.warn("[report-documents] ensure table:", err.message);
      return false;
    }
  }
}

/**
 * Persist uploaded PDF bytes to disk and insert one library row.
 * @param {object} opts
 */
export async function insertReportDocument(opts) {
  const ok = await ensureReportDocumentsTable();
  if (!ok) throw new Error("Không khởi tạo được bảng ReportDocuments");

  const {
    ownerUserId,
    direction,
    buffer,
    fileName,
    contentType = "application/pdf",
    fromUserId = null,
    toUserId = null,
    fromUserType = null,
    toUserType = null,
    periodKind = null,
    periodLabel = null,
    dateFrom = null,
    dateTo = null,
    shiftCode = null,
    zoneCodes = null,
    source = "manager_report",
    /** Reuse same relative path when cloning sent→received */
    storagePath = null,
  } = opts;

  let relPath = storagePath;
  let byteSize = buffer ? buffer.length : 0;
  let checksum = null;

  if (buffer) {
    const hash = crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 32);
    checksum = hash;
    const safeName = String(fileName || "report.pdf")
      .replace(/[^\w.\-()+\s\u00C0-\u024F]/gi, "_")
      .slice(0, 180);
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const diskName = `${stamp}_${safeName}`.replace(/\s+/g, "_");
    relPath = `reports/${diskName}`;
    const abs = path.join(reportsUploadDir, diskName);
    fs.writeFileSync(abs, buffer);
    byteSize = buffer.length;
  } else if (relPath) {
    const abs = path.join(reportsUploadDir, path.basename(relPath));
    if (fs.existsSync(abs)) {
      byteSize = fs.statSync(abs).size;
    }
  }
  if (!relPath) throw new Error("Thiếu storagePath / file");

  const pool = await getPool();
  const r = await pool
    .request()
    .input("fileName", sql.NVarChar(260), String(fileName || "report.pdf").slice(0, 260))
    .input("storagePath", sql.NVarChar(500), relPath)
    .input("contentType", sql.NVarChar(100), contentType)
    .input("byteSize", sql.Int, byteSize)
    .input("checksum", sql.VarChar(64), checksum)
    .input("ownerUserId", sql.Int, ownerUserId)
    .input("direction", sql.VarChar(20), direction)
    .input("fromUserId", sql.Int, fromUserId)
    .input("toUserId", sql.Int, toUserId)
    .input("fromUserType", sql.VarChar(20), fromUserType)
    .input("toUserType", sql.VarChar(20), toUserType)
    .input("periodKind", sql.VarChar(20), periodKind)
    .input("periodLabel", sql.NVarChar(100), periodLabel)
    .input("dateFrom", sql.Date, dateFrom)
    .input("dateTo", sql.Date, dateTo)
    .input("shiftCode", sql.VarChar(20), shiftCode)
    .input("zoneCodes", sql.NVarChar(200), zoneCodes)
    .input("source", sql.VarChar(40), source)
    .query(
      `INSERT INTO dbo.ReportDocuments (
         FileName, StoragePath, ContentType, ByteSize, Checksum,
         OwnerUserId, Direction, FromUserId, ToUserId, FromUserType, ToUserType,
         PeriodKind, PeriodLabel, DateFrom, DateTo, ShiftCode, ZoneCodes, Source
       )
       OUTPUT INSERTED.DocumentId AS documentId, INSERTED.CreatedAt AS createdAt
       VALUES (
         @fileName, @storagePath, @contentType, @byteSize, @checksum,
         @ownerUserId, @direction, @fromUserId, @toUserId, @fromUserType, @toUserType,
         @periodKind, @periodLabel, @dateFrom, @dateTo, @shiftCode, @zoneCodes, @source
       )`,
    );

  const row = r.recordset[0];
  return {
    documentId: String(row.documentId),
    storagePath: relPath,
    fileName: String(fileName || "report.pdf"),
    byteSize,
    direction,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
  };
}

export async function listReportDocuments(
  ownerUserId,
  { direction, source, shiftCode, zoneCode, periodKind, year, month } = {},
) {
  const ok = await ensureReportDocumentsTable();
  if (!ok) return [];

  const pool = await getPool();
  const req = pool.request().input("ownerUserId", sql.Int, ownerUserId);
  const parts = ["OwnerUserId = @ownerUserId"];
  if (direction) {
    req.input("direction", sql.VarChar(20), direction);
    parts.push("Direction = @direction");
  }
  if (source) {
    req.input("source", sql.VarChar(40), source);
    parts.push("Source = @source");
  }
  if (shiftCode && shiftCode !== "ALL") {
    req.input("shiftCode", sql.VarChar(20), shiftCode);
    parts.push("ShiftCode = @shiftCode");
  }
  if (zoneCode && zoneCode !== "ALL") {
    req.input("zoneCode", sql.NVarChar(50), `%${zoneCode}%`);
    parts.push("ISNULL(ZoneCodes, '') LIKE @zoneCode");
  }
  if (periodKind && periodKind !== "ALL") {
    req.input("periodKind", sql.VarChar(20), periodKind);
    parts.push("PeriodKind = @periodKind");
  }
  if (year) {
    req.input("year", sql.Int, year);
    parts.push(
      "(YEAR(ISNULL(DateFrom, CreatedAt)) = @year OR YEAR(ISNULL(DateTo, CreatedAt)) = @year)",
    );
  }
  if (month) {
    req.input("month", sql.Int, month);
    parts.push(
      "(MONTH(ISNULL(DateFrom, CreatedAt)) = @month OR MONTH(ISNULL(DateTo, CreatedAt)) = @month)",
    );
  }

  const r = await req.query(
    `SELECT
        DocumentId AS documentId,
        FileName AS fileName,
        StoragePath AS storagePath,
        ContentType AS contentType,
        ByteSize AS byteSize,
        Direction AS direction,
        FromUserId AS fromUserId,
        ToUserId AS toUserId,
        FromUserType AS fromUserType,
        ToUserType AS toUserType,
        PeriodKind AS periodKind,
        PeriodLabel AS periodLabel,
        CONVERT(varchar(10), DateFrom, 23) AS dateFrom,
        CONVERT(varchar(10), DateTo, 23) AS dateTo,
        ShiftCode AS shiftCode,
        ZoneCodes AS zoneCodes,
        Source AS source,
        CreatedAt AS createdAt
     FROM dbo.ReportDocuments
     WHERE ${parts.join(" AND ")}
     ORDER BY CreatedAt DESC`,
  );

  return r.recordset.map((row) => ({
    ...row,
    documentId: String(row.documentId),
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
  }));
}

export async function getOwnedDocument(ownerUserId, documentId) {
  const ok = await ensureReportDocumentsTable();
  if (!ok) return null;
  const pool = await getPool();
  const r = await pool
    .request()
    .input("ownerUserId", sql.Int, ownerUserId)
    .input("documentId", sql.BigInt, documentId)
    .query(
      `SELECT TOP 1
          DocumentId AS documentId,
          FileName AS fileName,
          StoragePath AS storagePath,
          ContentType AS contentType,
          ByteSize AS byteSize,
          OwnerUserId AS ownerUserId
       FROM dbo.ReportDocuments
       WHERE DocumentId = @documentId AND OwnerUserId = @ownerUserId`,
    );
  const row = r.recordset[0];
  if (!row) return null;
  return { ...row, documentId: String(row.documentId) };
}

export function absoluteReportPath(storagePath) {
  const rel = String(storagePath || "").replace(/^[/\\]+/, "").replace(/^uploads[/\\]/i, "");
  // storagePath stored as "reports/xxx.pdf"
  const name = path.basename(rel);
  return path.join(reportsUploadDir, name);
}

/** First active CEO for send-to-ceo fanout */
export async function findPrimaryCeoUserId() {
  const pool = await getPool();
  const r = await pool.request().query(
    `SELECT TOP 1 UserId FROM dbo.Users
     WHERE IsActive = 1 AND LOWER(UserType) IN ('ceo','admin')
     ORDER BY CASE WHEN LOWER(UserType) = 'ceo' THEN 0 ELSE 1 END, UserId`,
  );
  return r.recordset[0]?.UserId ?? null;
}

export { normalizeUserType, USER_TYPES };
