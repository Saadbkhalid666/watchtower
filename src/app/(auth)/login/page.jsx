import { redirect } from 'next/navigation';
import { ShieldCheck, AlertTriangle, Lock, Eye, Radio } from 'lucide-react';
import { getSession } from '@/lib/auth/session';
import { authConfigured } from '@/lib/auth/token';
import LoginForm from '@/components/auth/LoginForm';

export const metadata = { title: 'Sign in' };
export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }) {
  if (await getSession()) redirect('/overview');
  const { next } = await searchParams;
  const ok = authConfigured();
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <section className="relative hidden flex-col justify-between overflow-hidden border-r border-line bg-bg2 p-12 lg:flex">
        <svg className="pointer-events-none absolute -right-24 top-1/2 h-[640px] w-[640px] -translate-y-1/2 text-accent opacity-[0.14]" viewBox="0 0 400 400" fill="none" stroke="currentColor" aria-hidden>
          {[190, 140, 90, 40].map((r) => <circle key={r} cx="200" cy="200" r={r} strokeWidth="1" />)}
          <path d="M200 0v400M0 200h400" strokeWidth="1" strokeDasharray="3 7" /><path d="M200 200L340 70" strokeWidth="1.5" /><circle cx="340" cy="70" r="5" fill="currentColor" />
        </svg>
        <div className="relative flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-accent/10 text-accent ring-1 ring-accent/30"><ShieldCheck className="h-5 w-5" /></span><span className="font-semibold tracking-[0.2em]">WATCHTOWER</span></div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Your cameras.<br /><span className="text-accent">Your security.</span></h1>
          <p className="mt-4 text-ink2">A private monitoring dashboard for your home cameras. No public streams, no third-party cloud — just you.</p>
          <ul className="mt-8 space-y-3 text-sm text-ink2">
            {[[Lock, 'Single authorized user, protected sessions'], [Radio, 'Outbound-only connection from your home agent'], [Eye, 'Honest status — never a fake feed']].map(([I, t]) => <li key={t} className="flex items-center gap-3"><I className="h-4 w-4 text-accent" />{t}</li>)}
          </ul>
        </div>
        <p className="relative text-xs text-mute">Personal use only</p>
      </section>
      <section className="flex items-center justify-center p-6">
        <div className="animate-up w-full max-w-sm rounded-2xl border border-line bg-card p-7 shadow-2xl">
          <div className="mb-6 flex items-center gap-3 lg:hidden"><ShieldCheck className="h-6 w-6 text-accent" /><span className="font-semibold tracking-[0.2em]">WATCHTOWER</span></div>
          <h2 className="text-xl font-semibold">Welcome back</h2><p className="mb-6 mt-1 text-sm text-ink2">Sign in to open your dashboard.</p>
          {!ok && <div role="alert" className="mb-4 flex gap-2.5 rounded-xl border border-warn/30 bg-warn/10 p-3.5 text-sm text-warn"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span><strong>Setup required.</strong> Authentication is not configured. Set AUTH_EMAIL, AUTH_PASSWORD_HASH and SESSION_SECRET (see README).</span></div>}
          <LoginForm next={next} disabled={!ok} />
        </div>
      </section>
    </div>
  );
}
