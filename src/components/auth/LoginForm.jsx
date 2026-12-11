'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, LogIn } from 'lucide-react';
import { api } from '@/lib/utils/fetcher';
import { Button, Field, inputCls, cx } from '@/components/ui';

export default function LoginForm({ next, disabled }) {
  const router = useRouter();
  const [f, setF] = useState({ email: '', password: '', remember: false });
  const [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [fields, setFields] = useState({});

  async function submit(e) {
    e.preventDefault();
    const fe = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) fe.email = 'Enter a valid email address';
    if (!f.password) fe.password = 'Enter your password';
    setFields(fe); setErr('');
    if (Object.keys(fe).length) return;
    setBusy(true);
    try {
      await api('/api/auth/login', { method: 'POST', body: f });
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/overview');
      router.refresh();
    } catch (x) { setErr(x.message); setFields(x.fields || {}); setBusy(false); }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {err && <div role="alert" className="rounded-xl border border-err/30 bg-err/10 px-3.5 py-2.5 text-sm text-err">{err}</div>}
      <Field label="Email" error={fields.email}>{(id, bad) => <input id={id} type="email" autoComplete="username" autoFocus className={cx(inputCls, bad && 'border-err/60')} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} disabled={disabled} />}</Field>
      <Field label="Password" error={fields.password}>
        {(id, bad) => (
          <div className="relative">
            <input id={id} type={show ? 'text' : 'password'} autoComplete="current-password" className={cx(inputCls, 'pr-11', bad && 'border-err/60')} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} disabled={disabled} />
            <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-ink2 hover:text-ink">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
          </div>
        )}
      </Field>
      <label className="flex cursor-pointer items-center gap-2.5 text-sm text-ink2"><input type="checkbox" className="h-4 w-4 accent-[#86E72B]" checked={f.remember} onChange={(e) => setF({ ...f, remember: e.target.checked })} />Keep me signed in for 30 days</label>
      <Button variant="primary" type="submit" loading={busy} disabled={disabled} className="w-full"><LogIn className="h-4 w-4" />Sign in</Button>
    </form>
  );
}
