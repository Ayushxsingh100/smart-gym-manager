/**
 * Shared safety helpers for PostgreSQL backup restoration targets.
 */
export function extractDatabaseNameFromUrl(connectionUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(connectionUrl);
  } catch {
    throw new Error('Invalid DATABASE_URL_ADMIN format.');
  }
  const rawPath = parsed.pathname.replace(/^\/+/, '');
  if (!rawPath) {
    throw new Error('DATABASE_URL_ADMIN does not specify a target database name.');
  }
  return decodeURIComponent(rawPath);
}

export function validateRestoreTarget(params: {
  adminUrl: string;
  declaredTargetDb: string;
  allowProductionRestore?: boolean;
}): { ok: true; dbName: string } | { ok: false; reason: string } {
  let urlDb: string;
  try {
    urlDb = extractDatabaseNameFromUrl(params.adminUrl);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'Invalid DATABASE_URL_ADMIN' };
  }

  if (urlDb !== params.declaredTargetDb) {
    return {
      ok: false,
      reason: `DATABASE_URL_ADMIN points to '${urlDb}', which does NOT match declared target '${params.declaredTargetDb}'.`,
    };
  }

  if (!params.allowProductionRestore && !/(_test|_restore)$/.test(params.declaredTargetDb)) {
    return {
      ok: false,
      reason: `Refusing restore into non-disposable database '${params.declaredTargetDb}' (must end with _test or _restore).`,
    };
  }

  return { ok: true, dbName: urlDb };
}
