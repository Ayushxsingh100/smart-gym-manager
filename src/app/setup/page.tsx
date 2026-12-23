'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { IcoChevRight } from '@/components/GymNitiIcons';
import { ToastBanner } from '@/components/Sheets';
import { getInitials } from '@/lib/ui-format';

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
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [logoVersion, setLogoVersion] = useState(0);
  const [logoHint, setLogoHint] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  }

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
      .catch(() => showToast('Could not load settings'));
  }, [router]);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    try {
      const res = await fetch('/api/v1/gym', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim() ? phone.trim() : null,
          email: email.trim() ? email.trim() : null,
          address: address.trim() ? address.trim() : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error ?? 'Save failed');
        return;
      }
      setGym(data.gym);
      setDirty(false);
      showToast('Saved');
    } catch {
      showToast('Network error');
    } finally {
      setSaving(false);
    }
  }

  async function onLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 262_144) {
      setLogoHint('Use a smaller photo (under 256 KB)');
      return;
    }
    setLogoHint('');
    const bytes = await file.arrayBuffer();
    const res = await fetch('/api/v1/gym/logo', {
      method: 'POST',
      headers: { 'Content-Type': file.type },
      body: bytes,
    });
    const data = await res.json();
    if (!res.ok) {
      setLogoHint(data.error ?? 'Photo upload failed');
      return;
    }
    setGym((prev) => (prev ? { ...prev, has_logo: true } : prev));
    setLogoVersion((v) => v + 1);
    showToast('Photo saved');
  }

  async function onLogout() {
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <AppShell
      pageId="p-settings"
      gymNameOverride={gym?.name}
      hasLogoOverride={gym?.has_logo}
    >
      <div className="settings">
        <form id="gymform" onSubmit={onSave}>
          <header className="head">
            <h1>Settings</h1>
            <button
              className="btn go"
              id="gymsave"
              type="submit"
              disabled={!dirty || saving}
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </header>

          <div className="form">
            <div className="logo-row">
              <span
                className="gymmark"
                style={
                  gym?.has_logo
                    ? { backgroundImage: `url(/api/v1/gym/logo?v=${logoVersion})` }
                    : undefined
                }
              >
                {gym?.has_logo ? '' : getInitials(name || gym?.name)}
              </span>
              <div className="grow">
                Gym photo
                <br />
                {logoHint && <span className="red small">{logoHint}</span>}
              </div>
              <label className="btn pill" htmlFor="logofile">
                Change
              </label>
              <input
                className="vh"
                id="logofile"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={onLogoUpload}
              />
            </div>

            <div className="field">
              <label htmlFor="g1">Name</label>
              <input
                id="g1"
                name="gym"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="g2">Phone</label>
              <input
                id="g2"
                type="tel"
                placeholder="+91 98000 00000"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="g3">Email</label>
              <input
                id="g3"
                type="email"
                placeholder="Add email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="g4">Address</label>
              <textarea
                id="g4"
                rows={1}
                placeholder="Add address"
                value={address}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
          </div>

          <details>
            <summary>
              About
              <IcoChevRight />
            </summary>
            <div className="list">
              <div className="row">
                <span className="grow">Setup</span>
                <span className="sub">One gym</span>
              </div>
              <div className="row">
                <span className="grow">Time</span>
                <span className="sub">India</span>
              </div>
              <div className="row">
                <span className="grow">Money</span>
                <span className="sub">Rupee ₹</span>
              </div>
            </div>
          </details>

          <div className="list" style={{ marginTop: 14 }}>
            <button type="button" className="row red" onClick={onLogout}>
              Log out
            </button>
          </div>
        </form>
      </div>

      <ToastBanner message={toast} />
    </AppShell>
  );
}
