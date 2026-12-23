import type { CSSProperties } from 'react';
import { getInitials, planColor } from '@/lib/ui-format';

/**
 * Member plate (.av / .av.xl) — coloured rim reflects remaining plan days ÷ plan days.
 */
export function MemberPlate({
  name,
  pct,
  ringColor,
  trackColor,
  xl = false,
}: {
  name: string;
  pct: number;
  ringColor: string;
  trackColor: string;
  xl?: boolean;
}) {
  const style = {
    '--p': `${Math.max(0, Math.min(100, pct))}%`,
    '--c': ringColor,
    '--e': trackColor,
  } as CSSProperties;
  return (
    <span className={xl ? 'av xl' : 'av'} style={style} aria-hidden="true">
      {getInitials(name)}
    </span>
  );
}

/**
 * Plan plate (.disc / .disc.mini) — stamped with duration in days.
 */
export function PlanDisc({
  days,
  size,
  mini = false,
  color,
  hole,
}: {
  days: number;
  size?: number;
  mini?: boolean;
  color?: string;
  hole?: string;
}) {
  const s = color ?? planColor(days);
  if (mini) {
    const style = {
      '--s': s,
      ...(size ? { '--d': `${size}px` } : {}),
    } as CSSProperties;
    return (
      <span className="disc mini" style={style} aria-hidden="true">
        <b>{days}</b>
      </span>
    );
  }
  const style = {
    ...(size ? { '--m': `${size}px`, '--d': `${size}px` } : {}),
    '--s': s,
    ...(hole ? { '--hole': hole } : {}),
  } as CSSProperties;
  return (
    <span className="disc" style={style} aria-hidden="true">
      <b>{days}</b>
      <small>days</small>
    </span>
  );
}

/**
 * Money plate (.wheel) — green rim = received ÷ (received + pending).
 */
export function MoneyWheel({
  receivedPaise,
  pendingPaise,
  label,
}: {
  receivedPaise: bigint;
  pendingPaise: bigint;
  label: string;
}) {
  const posReceived = receivedPaise > 0n ? receivedPaise : 0n;
  const posPending = pendingPaise > 0n ? pendingPaise : 0n;
  const total = posReceived + posPending;
  const pct = total > 0n ? Number((posReceived * 1000n) / total) / 10 : 0;
  const style = { '--r': `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties;
  const discStyle = { '--s': '#5A5A60', '--hole': '#fff' } as CSSProperties;
  return (
    <span className="wheel" data-money style={style} role="img" aria-label={label}>
      <span className="disc" style={discStyle} />
    </span>
  );
}

/**
 * Days dial (.dial) — used once on the dark panel on the Member detail page.
 */
export function DaysDial({
  daysLeft,
  totalDays,
  status,
  wordLabel,
  subLabel,
}: {
  daysLeft: number;
  totalDays: number;
  status: 'active' | 'ending' | 'expired' | 'scheduled';
  wordLabel?: string;
  subLabel: string;
}) {
  const circumference = 2 * Math.PI * 89; // 559.20
  const fraction =
    status === 'expired'
      ? 0
      : status === 'scheduled'
        ? 1
        : Math.max(0, Math.min(1, daysLeft / Math.max(1, totalDays)));
  const dash = (fraction * circumference).toFixed(1);
  const strokeColor =
    status === 'expired'
      ? '#FF3B30'
      : status === 'ending'
        ? '#FF9F0A'
        : status === 'scheduled'
          ? '#0A84FF'
          : '#30D158';
  return (
    <div className="dial">
      <svg viewBox="0 0 196 196" aria-hidden="true">
        <circle cx="98" cy="98" r="89" stroke={status === 'expired' ? '#5A1F1F' : '#3A3A3D'} />
        {status !== 'expired' && (
          <circle
            className="on"
            cx="98"
            cy="98"
            r="89"
            stroke={strokeColor}
            strokeDasharray={`${dash} ${circumference.toFixed(1)}`}
          />
        )}
      </svg>
      <div>
        {wordLabel ? (
          <strong className="word">{wordLabel}</strong>
        ) : (
          <strong>{daysLeft}</strong>
        )}
        <span className="sub">{subLabel}</span>
      </div>
    </div>
  );
}

/**
 * Olympic barbell (.bell) — decoration on the login page ONLY (GymNiti rule 4).
 */
export function Barbell() {
  const plateStyle = (h: number, w: number, s: string, n: number) =>
    ({ '--h': h, '--w': w, '--s': s, '--f': 1, '--n': n }) as CSSProperties;
  return (
    <div className="floor">
      <div className="bell" role="img" aria-label="A loaded barbell">
        <div className="load l">
          <span className="collar" />
          <span className="plate" data-n="0" data-full="" style={plateStyle(206, 27, '#E5342B', 0)}><i /></span>
          <span className="plate" data-n="2" data-full="" style={plateStyle(190, 25, '#0071E3', 2)}><i /></span>
          <span className="plate" data-n="4" data-full="" style={plateStyle(164, 22, '#F5B700', 4)}><i /></span>
          <span className="plate" data-n="6" data-full="" style={plateStyle(128, 18, '#1FA34A', 6)}><i /></span>
          <span className="plate" data-n="8" data-full="" style={plateStyle(92, 15, '#E8E8ED', 8)}><i /></span>
        </div>
        <div className="shaft" />
        <div className="load r">
          <span className="collar" />
          <span className="plate" data-n="1" data-full="" style={plateStyle(206, 27, '#E5342B', 1)}><i /></span>
          <span className="plate" data-n="3" data-full="" style={plateStyle(190, 25, '#0071E3', 3)}><i /></span>
          <span className="plate" data-n="5" data-full="" style={plateStyle(164, 22, '#F5B700', 5)}><i /></span>
          <span className="plate" data-n="7" data-full="" style={plateStyle(128, 18, '#1FA34A', 7)}><i /></span>
          <span className="plate" data-n="9" data-full="" style={plateStyle(92, 15, '#E8E8ED', 9)}><i /></span>
        </div>
      </div>
    </div>
  );
}
