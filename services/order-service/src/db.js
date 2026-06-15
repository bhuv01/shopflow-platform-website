import pg from 'pg';
import { config } from './config.js';
const { Pool } = pg;
export const pool = new Pool({
  host: config.db.host, port: config.db.port, database: config.db.database,
  user: config.db.user, password: config.db.password, max: config.db.poolMax,
  ssl: config.db.ssl ? { rejectUnauthorized: false } : undefined,
  connectionTimeoutMillis: 5000,
});
export async function ping(){const r=await pool.query('SELECT 1 AS ok');return r.rows[0].ok===1;}
