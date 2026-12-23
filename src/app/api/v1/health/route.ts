import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { isIntegrationEnabled } from '@/integration/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  const startedAt = Date.now();
  let dbStatus: 'ok' | 'unconfigured' | 'error' = 'unconfigured';

  if (process.env.DATABASE_URL_APP) {
    try {
      await getPool('app').query('SELECT 1');
      dbStatus = 'ok';
    } catch {
      dbStatus = 'error';
    }
  }

  const healthy = dbStatus !== 'error';
  return NextResponse.json(
    {
      service: 'gymniti',
      status: healthy ? 'ok' : 'degraded',
      database: dbStatus,
      latency_ms: Date.now() - startedAt,
      operating_mode: 'standalone',
      integration_enabled: isIntegrationEnabled(),
    },
    { status: healthy ? 200 : 503 }
  );
}
