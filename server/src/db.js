import dotenv from "dotenv";
import sql from "mssql";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const trusted =
  String(process.env.DB_TRUSTED_CONNECTION || "false").toLowerCase() === "true";

/** @type {import('mssql').config} */
export const dbConfig = {
  server: process.env.DB_SERVER || "localhost",
  database: process.env.DB_DATABASE || "SmartFactoryDB",
  user: trusted ? undefined : process.env.DB_USER || "smartfactory_app",
  password: trusted ? undefined : process.env.DB_PASSWORD || "SmartFactory@2026",
  options: {
    encrypt: String(process.env.DB_ENCRYPT || "false") === "true",
    trustServerCertificate:
      String(process.env.DB_TRUST_SERVER_CERTIFICATE || "true") === "true",
    enableArithAbort: true,
  },
  pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
};

let pool;

export async function getPool() {
  if (pool) return pool;
  pool = await sql.connect(dbConfig);
  return pool;
}

export { sql };

export async function healthCheck() {
  const p = await getPool();
  const r = await p.request().query("SELECT DB_NAME() AS db, SYSUTCDATETIME() AS utcNow");
  return r.recordset[0];
}
