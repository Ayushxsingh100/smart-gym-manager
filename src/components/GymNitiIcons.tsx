export function GymNitiMark({
  size = 28,
  className = '',
  onDark = false,
}: {
  size?: number;
  className?: string;
  onDark?: boolean;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="4 4 92 92"
      role="img"
      aria-label="GymNiti"
    >
      <path
        d="M91.4 30A46 46 0 1 0 91.4 70H50A20 20 0 0 1 50 30Z"
        fill={onDark ? '#FFFFFF' : '#1D1D1F'}
      />
      <path
        d="M55 49H95.99A46 46 0 0 1 91.4 70.3H50V54A5 5 0 0 1 55 49Z"
        fill="#0071E3"
      />
    </svg>
  );
}

export function IcoHome() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3 9.5l7-6 7 6M5 8.5v8h10v-8" />
    </svg>
  );
}

export function IcoMembers() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="7.5" cy="7" r="3" />
      <path d="M2 16.5c.3-3 2.5-4.7 5.5-4.7s5.2 1.7 5.5 4.7" />
      <path d="M13 4.3a2.8 2.8 0 0 1 0 5.4M15 12.3c1.7.7 2.7 2.2 2.9 4.2" />
    </svg>
  );
}

export function IcoFees() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7.5" />
      <path d="M7.3 6.5h5.4M7.3 9h5.4M7.5 6.5h1.3c3.2 0 3.2 5 0 5H7.5l3.8 3.2" />
    </svg>
  );
}

export function IcoBell() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 3a4.8 4.8 0 0 0-4.8 4.8c0 4-1.7 5.4-1.7 5.4h13s-1.7-1.4-1.7-5.4A4.8 4.8 0 0 0 10 3zM8.3 16a1.9 1.9 0 0 0 3.4 0" />
    </svg>
  );
}

export function IcoPlans() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M6.8 10h6.4M5 5.5v9M15 5.5v9M2.3 7.8v4.4M17.7 7.8v4.4" strokeWidth={2} />
    </svg>
  );
}

export function IcoReports() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 16.5v-5M10 16.5v-13M16 16.5v-8.5" strokeWidth={2.6} />
    </svg>
  );
}

export function IcoSettings() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M3 6h7M14 6h3M3 14h3M10 14h7" />
      <circle cx="12" cy="6" r="2" />
      <circle cx="8" cy="14" r="2" />
    </svg>
  );
}

export function IcoLogout() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M8 3.5H5A1.5 1.5 0 0 0 3.5 5v10A1.5 1.5 0 0 0 5 16.5h3M12.5 13.5L16 10l-3.5-3.5M16 10H8" />
    </svg>
  );
}

export function IcoPlus() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 4v12M4 10h12" />
    </svg>
  );
}

export function IcoClose() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

export function IcoCheck() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 10.5l3.5 3.5L15.5 6.5" />
    </svg>
  );
}

export function IcoClock() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4.3l2.8 1.7" />
    </svg>
  );
}

export function IcoX() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

export function IcoCalendar() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" />
      <path d="M3 8.5h14M7 2.8v3M13 2.8v3" />
    </svg>
  );
}

export function IcoMoreDots() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="4.5" cy="10" r="1.3" fill="currentColor" />
      <circle cx="10" cy="10" r="1.3" fill="currentColor" />
      <circle cx="15.5" cy="10" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function IcoSearch() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="8.8" cy="8.8" r="5.3" />
      <path d="M13 13l4 4" />
    </svg>
  );
}

export function IcoChevRight() {
  return (
    <svg className="ico chev" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M7.5 4.5L13 10l-5.5 5.5" />
    </svg>
  );
}

export function IcoChevLeft() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M12.5 4.5L7 10l5.5 5.5" />
    </svg>
  );
}

export function IcoPhone() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M6.5 3.2L4.3 4.3C3 9.5 9.8 16.9 15.7 15.7l1.1-2.2-3.3-2.3-1.7 1.3C10.3 11.8 8.3 9.8 7.5 8.2l1.3-1.7z" />
    </svg>
  );
}

export function IcoEdit() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4 16l.8-3.5L13.3 4a1.7 1.7 0 0 1 2.7 2.7L7.5 15.2z" />
    </svg>
  );
}

export function IcoDownload() {
  return (
    <svg className="ico" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 3v9.5M6 9l4 4 4-4M4 16.5h12" />
    </svg>
  );
}
