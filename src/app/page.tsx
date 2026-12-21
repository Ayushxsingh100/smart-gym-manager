import Link from 'next/link';
import { Dumbbell } from 'lucide-react';

export default function HomePage() {
  return (
    <section className="space-y-6 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
          <Dumbbell className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-semibold">Smart Gym Manager</h1>
          <p className="text-sm text-slate-600">Standalone mode · Phase 1 foundation</p>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-slate-700">
        Manage your gym workspace, plans, members, fees, and renewal follow-ups from your phone.
        Owner accounts are provisioned by your operator.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Link
          href="/login"
          className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
        >
          Owner Login
        </Link>
        <Link
          href="/setup"
          className="inline-flex items-center justify-center rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Gym Setup
        </Link>
      </div>
    </section>
  );
}
