'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav } from '@/components/AppNav';

interface GymProfile {
  id: string;
  name: string;
  phone_e164: string | null;
  email: string | null;
  address: string | null;
  has_logo: boolean;
  timezone: string;
  currency_code: string;
  expiring_window_days: number;
  operating_mode: string;
}

export default function GymSetupPage() {
  const router = useRouter();
  const [gym, setGym] = useState<GymProfile | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/v1/gym')
      .then(async (res) => {
        if (res.status === 401) {
          router.push('/login');
          return;
        }
        const data = await res.json();
        if (data.gym) {
          setGym(data.gym);
          setName(data.gym.name ?? '');
          setPhone(data.gym.phone_e164 ?? '');
          setEmail(data.gym.email ?? '');
          setAddress(data.gym.address ?? '');
        }
      })
      .catch(() => setError('Could not load gym profile'));
  }, [router]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setStatus(null);
    const res = await fetch('/api/v1/gym', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        phone: phone.trim() ? phone.trim() : null,
        email: email.trim() ? email.trim() : null,
        address: address.trim() ? address.trim() : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Save failed');
      return;
    }
    setGym(data.gym);
    setStatus('Gym profile saved.');
  }

  async function onLogout() {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  async function onLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setStatus(null);
    const bytes = await file.arrayBuffer();
    const res = await fetch('/api/v1/gym/logo', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: bytes,
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? 'Logo upload failed');
      return;
    }
    setStatus('Gym logo uploaded and validated.');
  }

  if (!gym && !error) {
    return (
      <div>
        <AppNav />
        <p className="text-sm text-slate-600">Loading gym workspace...</p>
      </div>
    );
  }

  return (
    <div>
      <AppNav />
      <section className="space-y-5 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-semibold">Gym Setup</h1>
            {gym && (
              <p className="text-xs text-slate-500">
                Mode: {gym.operating_mode} · Timezone: {gym.timezone} · Currency: {gym.currency_code}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Log out
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 p-3">
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Gym logo (PNG / JPEG / WEBP, max 256 KB, SVG rejected)
          </label>
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onLogoUpload} className="text-xs" />
        </div>

      <form onSubmit={onSave} className="space-y-4">
        <div>
          <label htmlFor="name" className="mb-1 block text-sm font-medium text-slate-700">
            Gym name
          </label>
          <input
            id="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="phone" className="mb-1 block text-sm font-medium text-slate-700">
            Phone (+91 or 10-digit Indian mobile)
          </label>
          <input
            id="phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="email" className="mb-1 block text-sm font-medium text-slate-700">
            Contact email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label htmlFor="address" className="mb-1 block text-sm font-medium text-slate-700">
            Address
          </label>
          <textarea
            id="address"
            rows={2}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {status && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{status}</p>}
        <button
          type="submit"
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Save Gym Profile
        </button>
      </form>
    </section>
    </div>
  );
}
