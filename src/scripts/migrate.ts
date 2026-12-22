import fs from 'node:fs/promises';
import path from 'node:path';
import { loadEnvFile } from '../lib/env';
import { closeAllPools, getPool } from '../lib/db';

loadEnvFile();

async function main() {
  const pool = getPool('migrator');
  const migrationsDir = path.resolve(process.cwd(), 'db/migrations');
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    for (const file of files) {
      const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [file]);
      if (existing.rowCount && existing.rowCount > 0) {
        console.log(`[skip] ${file}`);
        continue;
      }
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      console.log(`[apply] ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`[ok] ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      }
    }
  } finally {
    client.release();
    await closeAllPools();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
