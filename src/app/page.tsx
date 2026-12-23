import { redirect } from 'next/navigation';
import { getActiveSessionFromCookie } from '@/modules/auth/session';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const session = await getActiveSessionFromCookie();
  if (session) {
    redirect('/dashboard');
  }
  redirect('/login');
}
