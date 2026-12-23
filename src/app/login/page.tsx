'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { GymNitiMark } from '@/components/GymNitiIcons';
import { Barbell } from '@/components/GymNitiPlates';
import { ToastBanner } from '@/components/Sheets';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'Invalid email or password');
        return;
      }
      router.push('/dashboard');
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className="screen" id="p-login">
        <div className="login">
          <GymNitiMark size={68} className="mark" />
          <h1>GymNiti</h1>
          <form id="loginform" onSubmit={onSubmit} noValidate>
            <div className="form stack">
              <div className="field">
                <label htmlFor="email">Email</label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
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
            <button className="btn go big" type="submit" disabled={loading}>
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
          <Barbell />
        </div>
      </section>
      <ToastBanner message={null} />
    </>
  );
}
