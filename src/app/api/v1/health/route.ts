import { NextResponse } from 'next/server';
import { getPool } from '@/lib/db';
import { isIntegrationEnabled } from '@/integration/types';

export async function GET() {
  let dbStatus: 'ok' | 'unconfigured' | 'error' = 'unconfigured';
  if (process.env.DATABASE_URL_APP) {
    try {
      await getPool('app').query('SELECT 1');
      dbStatus = 'ok';
    } catch {
      dbStatus = 'error';
    }
  }

  return NextResponse.json({
    status: dbStatus === 'error' ? 'degraded' : 'ok',
    database: dbStatus,
    operating_mode: 'standalone',
    integration_enabled: isIntegrationEnabled(),
  });
}
