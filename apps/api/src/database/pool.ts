import mysql from 'mysql2/promise';
import { config } from '../common/config.js';

export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  queueLimit: 0,
  timezone: '+00:00', // Ensure UTC everywhere per docs/03-domain.md
  decimalNumbers: false,
});
