import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { extractDatabaseNameFromUrl, validateRestoreTarget } from '@/lib/restore-guard';

describe('database restore target & backup encryption guards', () => {
  it('parses actual DB names cleanly across query strings and URL encoding', () => {
    expect(extractDatabaseNameFromUrl('postgresql://u:p@host:5432/smart_gym_manager_restore?sslmode=require')).toBe(
      'smart_gym_manager_restore'
    );
    expect(extractDatabaseNameFromUrl('postgresql://u:p@host/my%5Ftest')).toBe('my_test');
  });

  it('rejects mismatched URL DB name vs declared target and non-disposable DBs', () => {
    const mismatch = validateRestoreTarget({
      adminUrl: 'postgresql://u:p@host:5432/production_db',
      declaredTargetDb: 'smart_gym_manager_restore',
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.reason).toContain('does NOT match');

    const nonDisposable = validateRestoreTarget({
      adminUrl: 'postgresql://u:p@host:5432/smart_gym_manager',
      declaredTargetDb: 'smart_gym_manager',
    });
    expect(nonDisposable.ok).toBe(false);
    if (!nonDisposable.ok) expect(nonDisposable.reason).toContain('non-disposable');

    const ok = validateRestoreTarget({
      adminUrl: 'postgresql://u:p@host:5432/smart_gym_manager_restore',
      declaredTargetDb: 'smart_gym_manager_restore',
    });
    expect(ok).toEqual({ ok: true, dbName: 'smart_gym_manager_restore' });
  });

  it('scripts/restore-db.ps1 rejects mismatched target BEFORE bootstrap or pg_restore', () => {
    if (process.platform !== 'win32') return;
    let failed = false;
    let stderr = '';
    try {
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          'scripts/restore-db.ps1',
          '-DumpFile',
          'nonexistent.dump',
          '-TargetDb',
          'smart_gym_manager_restore',
        ],
        {
          env: {
            ...process.env,
            DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/wrong_target_db',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (err: unknown) {
      failed = true;
      stderr = String((err as { stderr?: Buffer }).stderr ?? '');
    }
    expect(failed).toBe(true);
    expect(stderr).toContain('TARGET MISMATCH');
  });

  it('scripts/restore-db.ps1 rejects non-disposable DB without ALLOW_PRODUCTION_RESTORE=YES', () => {
    if (process.platform !== 'win32') return;
    let failed = false;
    let stderr = '';
    try {
      execFileSync(
        'powershell',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-File',
          'scripts/restore-db.ps1',
          '-DumpFile',
          'nonexistent.dump',
          '-TargetDb',
          'smart_gym_manager',
        ],
        {
          env: {
            ...process.env,
            DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/smart_gym_manager',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (err: unknown) {
      failed = true;
      stderr = String((err as { stderr?: Buffer }).stderr ?? '');
    }
    expect(failed).toBe(true);
    expect(stderr).toContain('non-disposable');
  });

  it('scripts/backup-db.ps1 fails safely when encryption is requested but age is unavailable', () => {
    if (process.platform !== 'win32') return;
    let failed = false;
    let stderr = '';
    try {
      execFileSync(
        'powershell',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/backup-db.ps1'],
        {
          env: {
            ...process.env,
            DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/smart_gym_manager_test',
            BACKUP_REQUIRE_ENCRYPTION: 'true',
            BACKUP_AGE_RECIPIENT: 'age1exampletestkey0000000000000000000000000000000000000000000',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (err: unknown) {
      failed = true;
      stderr = String((err as { stderr?: Buffer }).stderr ?? '');
    }
    expect(failed).toBe(true);
    expect(stderr).toMatch(/age.*not installed|Refusing plaintext fallback/i);
  });
});
