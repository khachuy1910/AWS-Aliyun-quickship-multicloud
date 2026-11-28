/**
 * QuickShip Migration Runner (P3)
 * Follows guidelines in docs/04-data.md:
 * - Creates schema_migrations table if not present
 * - Validates sha256 checksums of previously applied migrations
 * - Applies pending migrations in alphanumeric order
 * - Records applied migrations with timestamp and checksum
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export function getFileChecksum(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function runMigrations(connection) {
  console.log('[P3 Migration Runner] Initializing...');

  // 1. Ensure schema_migrations table exists
  await connection.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(50) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME(3) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
  `);

  // 2. Fetch applied migrations
  const [rows] = await connection.query(`
    SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version ASC;
  `);
  const appliedMap = new Map();
  for (const row of rows) {
    appliedMap.set(row.version, row);
  }

  // 3. Scan migration files
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });
  }

  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  console.log(`[P3 Migration Runner] Found ${files.length} migration file(s).`);

  let appliedCount = 0;

  for (const file of files) {
    const version = file.split('_')[0];
    const filePath = path.join(MIGRATIONS_DIR, file);
    const checksum = getFileChecksum(filePath);

    if (appliedMap.has(version)) {
      const existing = appliedMap.get(version);
      if (existing.checksum !== checksum) {
        throw new Error(
          `[SECURITY ERROR] Checksum mismatch for migration "${file}" (version ${version})!\n` +
          `Expected: ${existing.checksum}\nActual:   ${checksum}\n` +
          `Never modify an already-applied migration file. Add a new migration instead.`
        );
      }
      console.log(`[P3 Migration Runner] Skipping ${file} (already applied at ${existing.applied_at})`);
      continue;
    }

    // Apply pending migration
    console.log(`[P3 Migration Runner] Applying ${file}...`);
    const sqlContent = fs.readFileSync(filePath, 'utf8');

    // Split statements safely by semicolon at line end
    const statements = sqlContent
      .split(/;\s*$/m)
      .map(s => s.trim())
      .filter(s => s.length > 0 && !s.startsWith('--'));

    for (const stmt of statements) {
      if (stmt.trim()) {
        await connection.query(stmt);
      }
    }

    // Record migration in schema_migrations
    await connection.query(
      `INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, NOW(3))`,
      [version, file, checksum]
    );

    console.log(`[P3 Migration Runner] Successfully applied ${file} (checksum: ${checksum.slice(0, 8)}...)`);
    appliedCount++;
  }

  console.log(`[P3 Migration Runner] Migration run completed. ${appliedCount} new migration(s) applied.`);
  return { total: files.length, applied: appliedCount };
}

// Standalone runner execution if invoked directly
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mysqlModule = await import('mysql2/promise').catch(() => null);
  if (!mysqlModule) {
    console.error('[P3 Migration Runner] mysql2 is not yet installed in local workspace. Please run `npm install` after workspace bootstrap.');
    process.exit(1);
  }

  const { createConnection } = mysqlModule;
  const config = {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'quickship',
    multipleStatements: true,
  };

  console.log(`[P3 Migration Runner] Connecting to MySQL at ${config.host}:${config.port}/${config.database}...`);
  let connection;
  try {
    connection = await createConnection(config);
    await runMigrations(connection);
  } catch (err) {
    console.error('[P3 Migration Runner] Migration failed:', err.message);
    process.exit(1);
  } finally {
    if (connection) await connection.end();
  }
}
