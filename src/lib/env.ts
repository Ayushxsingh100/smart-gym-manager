import fs from 'node:fs';
import path from 'node:path';

/**
 * Zero-dependency environment file loader for standalone Node scripts and tests.
 * Never overwrites variables already provided in process.env.
 * Never prints secret values.
 */
export function loadEnvFile(
  preferredFiles: string[] = ['.env.local', '.env'],
  override = false
): string[] {
  const loaded: string[] = [];
  const explicitFile = process.env.SGM_ENV_FILE;
  const candidates = explicitFile ? [explicitFile] : preferredFiles;

  for (const relPath of candidates) {
    const absPath = path.resolve(process.cwd(), relPath);
    if (!fs.existsSync(absPath)) continue;

    const raw = fs.readFileSync(absPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;

      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (override || process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    loaded.push(relPath);
    if (explicitFile) break;
  }

  return loaded;
}

/**
 * Safety guard preventing integration/E2E tests from modifying a non-test database.
 */
export function assertSafeTestDatabaseUrl(urlStr: string | undefined, label: string): void {
  if (!urlStr) return;
  let dbName = '';
  try {
    dbName = new URL(urlStr).pathname.replace(/^\//, '');
  } catch {
    throw new Error(`${label} is not a valid PostgreSQL connection URL`);
  }
  if (process.env.ALLOW_TEST_DB === 'true') return;
  if (!dbName.toLowerCase().endsWith('_test')) {
    throw new Error(
      `Refusing to run tests against non-test database "${dbName}" (${label}). Database name must end with "_test" (or set ALLOW_TEST_DB=true).`
    );
  }
}
