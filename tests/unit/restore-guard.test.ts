import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { extractDatabaseNameFromUrl, validateRestoreTarget } from '@/lib/restore-guard';

function findGitBash(): string | null {
  const candidates = [
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    '/bin/bash',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

describe('database restore target, LF line endings, checksum & backup encryption guards', () => {
  it('enforces LF line endings on shell scripts and Dockerfile files', () => {
    for (const rel of ['scripts/backup-db.sh', 'scripts/restore-db.sh', 'Dockerfile.web', 'Dockerfile.worker']) {
      const content = fs.readFileSync(path.resolve(rel), 'utf8');
      expect(content.includes('\r\n'), `${rel} must use LF, not CRLF`).toBe(false);
    }
  });

  it('shell scripts pass bash -n syntax check', () => {
    const bash = findGitBash();
    if (!bash) return;
    execFileSync(bash, ['-n', 'scripts/backup-db.sh']);
    execFileSync(bash, ['-n', 'scripts/restore-db.sh']);
  });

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

  it('scripts/restore-db.ps1 rejects mismatched target and missing/bad checksums (incl. paths with spaces)', () => {
    if (process.platform !== 'win32') return;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymniti spaces '));
    const dumpPath = path.join(tmpDir, 'demo archive.dump');
    fs.writeFileSync(dumpPath, 'synthetic-not-a-real-dump');

    try {
      // 1. Mismatched DB URL vs target
      let err1 = '';
      try {
        execFileSync(
          'powershell',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/restore-db.ps1', '-DumpFile', dumpPath, '-TargetDb', 'smart_gym_manager_restore'],
          { env: { ...process.env, DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/wrong_db' }, stdio: ['ignore', 'pipe', 'pipe'] }
        );
      } catch (e: unknown) {
        err1 = String((e as { stderr?: Buffer }).stderr ?? '');
      }
      expect(err1).toContain('TARGET MISMATCH');

      // 2. Missing mandatory .sha256 file
      let err2 = '';
      try {
        execFileSync(
          'powershell',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/restore-db.ps1', '-DumpFile', dumpPath, '-TargetDb', 'smart_gym_manager_restore'],
          { env: { ...process.env, DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/smart_gym_manager_restore' }, stdio: ['ignore', 'pipe', 'pipe'] }
        );
      } catch (e: unknown) {
        err2 = String((e as { stderr?: Buffer }).stderr ?? '');
      }
      expect(err2).toContain('Mandatory checksum file missing');

      // 3. Invalid/mismatched checksum
      const shaPath = `${dumpPath}.sha256`;
      const badDigest = crypto.createHash('sha256').update('wrong-content').digest('hex');
      fs.writeFileSync(shaPath, `${badDigest}  demo archive.dump\n`);
      let err3 = '';
      try {
        execFileSync(
          'powershell',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/restore-db.ps1', '-DumpFile', dumpPath, '-TargetDb', 'smart_gym_manager_restore'],
          { env: { ...process.env, DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/smart_gym_manager_restore' }, stdio: ['ignore', 'pipe', 'pipe'] }
        );
      } catch (e: unknown) {
        err3 = String((e as { stderr?: Buffer }).stderr ?? '');
      }
      expect(err3).toContain('SHA-256 checksum mismatch');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 30_000);

  it('scripts/restore-db.sh rejects mismatched target and missing checksum under bash', () => {
    const bash = findGitBash();
    if (!bash) return;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gymniti bash '));
    const dumpPath = path.join(tmpDir, 'relocated backup.dump');
    fs.writeFileSync(dumpPath, 'synthetic-archive');
    try {
      let err1 = '';
      try {
        execFileSync(bash, ['scripts/restore-db.sh', dumpPath, 'smart_gym_manager_restore'], {
          env: { ...process.env, DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/wrong_target' },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e: unknown) {
        err1 = String((e as { stderr?: Buffer }).stderr ?? '');
      }
      expect(err1).toContain('TARGET MISMATCH');

      let err2 = '';
      try {
        execFileSync(bash, ['scripts/restore-db.sh', dumpPath, 'smart_gym_manager_restore'], {
          env: { ...process.env, DATABASE_URL_ADMIN: 'postgresql://postgres:fake@localhost:5432/smart_gym_manager_restore' },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (e: unknown) {
        err2 = String((e as { stderr?: Buffer }).stderr ?? '');
      }
      expect(err2).toContain('Mandatory checksum file missing');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('scripts/backup-db.ps1 fails safely when encryption is requested but age is unavailable', () => {
    if (process.platform !== 'win32') return;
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
    } catch (e: unknown) {
      stderr = String((e as { stderr?: Buffer }).stderr ?? '');
    }
    expect(stderr).toMatch(/age.*not installed|Refusing plaintext fallback/i);
  });
});
