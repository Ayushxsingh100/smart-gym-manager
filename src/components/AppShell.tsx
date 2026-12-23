'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  GymNitiMark,
  IcoBell,
  IcoClose,
  IcoFees,
  IcoHome,
  IcoLogout,
  IcoMembers,
  IcoMoreDots,
  IcoPlans,
  IcoReports,
  IcoSettings,
} from '@/components/GymNitiIcons';
import { getInitials } from '@/lib/ui-format';

interface ShellInfo {
  gymName: string;
  hasLogo: boolean;
  pendingFollowUps: number;
}

export function AppShell({
  children,
  pageId,
  gymNameOverride,
  hasLogoOverride,
  pendingCountOverride,
}: {
  children: ReactNode;
  pageId?: string;
  gymNameOverride?: string;
  hasLogoOverride?: boolean;
  pendingCountOverride?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const moreRef = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<ShellInfo>({
    gymName: gymNameOverride ?? 'Gym',
    hasLogo: hasLogoOverride ?? false,
    pendingFollowUps: pendingCountOverride ?? 0,
  });

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/v1/gym').then((r) => (r.ok ? r.json() : null)),
      fetch('/api/v1/follow-ups?status=pending_queue').then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([g, f]) => {
        if (!active) return;
        setInfo((prev) => ({
          gymName: g?.gym?.name ?? prev.gymName,
          hasLogo: Boolean(g?.gym?.has_logo),
          pendingFollowUps: Array.isArray(f?.followUps) ? f.followUps.length : prev.pendingFollowUps,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const effectiveGymName = gymNameOverride ?? info.gymName;
  const effectiveHasLogo = hasLogoOverride ?? info.hasLogo;
  const effectivePending = pendingCountOverride ?? info.pendingFollowUps;

  const isNav = (href: string) =>
    pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
  const inMore = isNav('/plans') || isNav('/reports') || isNav('/setup');

  async function onLogout() {
    moreRef.current?.close();
    await fetch('/api/v1/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  return (
    <>
      <aside className="side">
        <Link className="brand" href="/dashboard">
          <GymNitiMark size={28} />
          GymNiti
        </Link>
        <nav className="nav" aria-label="Main">
          <Link href="/dashboard" aria-current={isNav('/dashboard') ? 'page' : undefined}>
            <IcoHome />
            Home
          </Link>
          <Link href="/members" aria-current={isNav('/members') ? 'page' : undefined}>
            <IcoMembers />
            Members
          </Link>
          <Link href="/fees" aria-current={isNav('/fees') ? 'page' : undefined}>
            <IcoFees />
            Fees
          </Link>
          <Link href="/follow-ups" aria-current={isNav('/follow-ups') ? 'page' : undefined}>
            <IcoBell />
            Reminders
            {effectivePending > 0 && <em data-fcount>{effectivePending}</em>}
          </Link>
          <Link href="/plans" aria-current={isNav('/plans') ? 'page' : undefined}>
            <IcoPlans />
            Plans
          </Link>
          <Link href="/reports" aria-current={isNav('/reports') ? 'page' : undefined}>
            <IcoReports />
            Reports
          </Link>
          <Link href="/setup" aria-current={isNav('/setup') ? 'page' : undefined}>
            <IcoSettings />
            Settings
          </Link>
        </nav>
        <div className="gym">
          <span
            className="gymmark sm"
            style={
              effectiveHasLogo
                ? { backgroundImage: 'url(/api/v1/gym/logo)' }
                : undefined
            }
          >
            {effectiveHasLogo ? '' : getInitials(effectiveGymName)}
          </span>
          <span>
            <b data-gym>{effectiveGymName}</b>
            <span className="small sub">Owner</span>
          </span>
          <button
            type="button"
            className="out"
            onClick={onLogout}
            aria-label="Log out"
            title="Log out"
          >
            <IcoLogout />
          </button>
        </div>
      </aside>

      <main>
        <section className="screen page" id={pageId}>
          {children}
        </section>
      </main>

      <nav className="tabs" aria-label="Main">
        <Link href="/dashboard" aria-current={isNav('/dashboard') ? 'page' : undefined}>
          <IcoHome />
          Home
        </Link>
        <Link href="/members" aria-current={isNav('/members') ? 'page' : undefined}>
          <IcoMembers />
          Members
        </Link>
        <Link href="/fees" aria-current={isNav('/fees') ? 'page' : undefined}>
          <IcoFees />
          Fees
        </Link>
        <Link href="/follow-ups" aria-current={isNav('/follow-ups') ? 'page' : undefined}>
          <IcoBell />
          Reminders
          {effectivePending > 0 && <em data-fcount>{effectivePending}</em>}
        </Link>
        <button
          type="button"
          onClick={() => moreRef.current?.showModal()}
          aria-current={inMore ? 'page' : undefined}
        >
          <IcoMoreDots />
          More
        </button>
      </nav>

      <dialog
        ref={moreRef}
        id="more"
        aria-labelledby="more-t"
        onClick={(e) => {
          if (e.target === moreRef.current) moreRef.current.close();
        }}
      >
        <form method="dialog">
          <div className="shead">
            <div>
              <h2 id="more-t">More</h2>
            </div>
            <button
              type="button"
              onClick={() => moreRef.current?.close()}
              aria-label="Close"
            >
              <IcoClose />
            </button>
          </div>
          <div className="list">
            <Link className="row" href="/plans" onClick={() => moreRef.current?.close()}>
              <span className="link"><IcoPlans /></span>
              Plans
            </Link>
            <Link className="row" href="/reports" onClick={() => moreRef.current?.close()}>
              <span className="link"><IcoReports /></span>
              Reports
            </Link>
            <Link className="row" href="/setup" onClick={() => moreRef.current?.close()}>
              <span className="link"><IcoSettings /></span>
              Settings
            </Link>
            <button type="button" className="row red" onClick={onLogout}>
              <IcoLogout />
              Log out
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
