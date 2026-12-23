'use client';

import { Suspense, useState, type FormEvent } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { GymNitiMark } from '@/components/GymNitiIcons';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const token = searchParams.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Reset failed');
        return;
      }
      setMessage('Password reset and existing sessions revoked. Redirecting...');
      setTimeout(() => router.push('/login'), 1200);
    } catch {
      setError('Network error.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="form stack">
        <div className="field">
          <label htmlFor="password">New password (min 10 characters)</label>
          <input
            id="password"
            type="password"
            minLength={10}
            required
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
      </div>
      {error && (
        <p role="alert" className="errnote" style={{ textAlign: 'center' }}>
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="oknote" style={{ textAlign: 'center' }}>
          {message}
        </p>
      )}
      <button type="submit" disabled={loading || !token} className="btn go big">
        {loading ? 'Resetting...' : 'Reset Password'}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <section className="screen" id="p-reset-password">
      <div className="login">
        <GymNitiMark size={68} className="mark" />
        <h1>GymNiti</h1>
        <p className="sub" style={{ marginTop: -18, marginBottom: 24 }}>
          Reset your password
        </p>
        <Suspense fallback={<p className="sub">Loading...</p>}>
          <ResetPasswordForm />
        </Suspense>
      </div>
    </section>
  );
}
