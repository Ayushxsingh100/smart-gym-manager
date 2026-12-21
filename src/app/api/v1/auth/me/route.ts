import { NextResponse } from 'next/server';
import { getActiveSessionFromCookie } from '@/modules/auth/session';

export async function GET() {
  const session = await getActiveSessionFromCookie();
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return NextResponse.json({
    user: {
      id: session.userId,
      gymId: session.gymId,
      email: session.email,
      fullName: session.fullName,
      role: session.role,
    },
  });
}
