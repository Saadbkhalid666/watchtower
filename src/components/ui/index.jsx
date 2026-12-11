'use client';
import { useEffect, useId } from 'react';
import { Loader2, X, AlertTriangle, Inbox } from 'lucide-react';

export const cx = (...a) => a.filter(Boolean).join(' ');
export const TONE = {
  ok: 'text-ok bg-ok/10 border-ok/30', warn: 'text-warn bg-warn/10 border-warn/30', err: 'text-err bg-err/10 border-err/30',
  accent: 'text-accent bg-accent/10 border-accent/30', neutral: 'text-ink2 bg-white/5 border-line',
};
export const DOT = { ok: 'bg-ok', warn: 'bg-warn', err: 'bg-err', accent: 'bg-accent', neutral: 'bg-mute' };
export const inputCls = 'w-full rounded-xl border border-line bg-bg2 px-3.5 py-2.5 text-sm text-ink placeholder:text-mute transition focus:border-accent/60 focus:outline-none disabled:opacity-50';

export const Card = ({ className, ...p }) => <div className={cx('rounded-2xl border border-line bg-card', className)} {...p} />;

const BTN = {
  primary: 'bg-accent text-bg hover:bg-accent2 font-semibold', secondary: 'bg-elev text-ink border border-line hover:border-white/25',
  ghost: 'text-ink2 hover:text-ink hover:bg-white/5', danger: 'bg-err/10 text-err border border-err/30 hover:bg-err/20',
};
export function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...p }) {
  return (
    <button disabled={disabled || loading} className={cx('inline-flex items-center justify-center gap-2 rounded-xl text-sm transition disabled:cursor-not-allowed disabled:opacity-50', size === 'sm' ? 'px-3 py-1.5' : 'px-4 py-2.5', BTN[variant], className)} {...p}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{children}
    </button>
  );
}

export const Badge = ({ tone = 'neutral', dot, className, children }) => (
  <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium', TONE[tone], className)}>
    {dot && <span className={cx('h-1.5 w-1.5 rounded-full', DOT[tone])} aria-hidden />}{children}
  </span>
);

const STATE = { online: ['ok', 'Online'], offline: ['err', 'Offline'], connecting: ['warn', 'Connecting'], disabled: ['neutral', 'Disabled'] };
export function StatusBadge({ live }) {
  const [tone, label] = STATE[live?.state] || ['neutral', 'Unknown'];
  return <span className="inline-flex items-center gap-1.5"><Badge tone={tone} dot>{label}</Badge>{live?.demo && <Badge tone="warn">DEMO</Badge>}</span>;
}

export function Modal({ open, onClose, title, children, wide }) {
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = ''; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className={cx('animate-up max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-line bg-elev p-5 shadow-2xl sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id={id} className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-ink2 hover:bg-white/5 hover:text-ink"><X className="h-5 w-5" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ open, title, text, confirmLabel = 'Delete', loading, onConfirm, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-ink2">{text}</p>
      <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={loading} onClick={onConfirm}>{confirmLabel}</Button></div>
    </Modal>
  );
}

export function Field({ label, error, hint, children }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">{label}</label>
      {typeof children === 'function' ? children(id, !!error) : children}
      {error ? <p role="alert" className="mt-1.5 text-xs text-err">{error}</p> : hint && <p className="mt-1.5 text-xs text-mute">{hint}</p>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx('relative h-6 w-11 shrink-0 rounded-full border border-line transition disabled:opacity-50', checked ? 'bg-accent' : 'bg-bg2')}>
      <span className={cx('absolute top-0.5 h-5 w-5 rounded-full transition-all', checked ? 'left-[22px] bg-bg' : 'left-0.5 bg-ink2')} />
    </button>
  );
}

export const Spinner = ({ className }) => <Loader2 className={cx('h-5 w-5 animate-spin text-accent', className)} aria-label="Loading" />;
export const Skeleton = ({ className }) => <div className={cx('animate-pulse rounded-xl bg-white/5', className)} />;

export function EmptyState({ icon: Icon = Inbox, title, text, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 rounded-2xl border border-line bg-elev p-3.5 text-ink2"><Icon className="h-6 w-6" /></div>
      <h3 className="font-medium">{title}</h3>{text && <p className="mt-1 max-w-sm text-sm text-ink2">{text}</p>}{action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return <Card className="border-err/30"><EmptyState icon={AlertTriangle} title="Something went wrong" text={message} action={onRetry && <Button onClick={onRetry}>Try again</Button>} /></Card>;
}

export const PageHeader = ({ title, text, actions }) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{text && <p className="mt-1 text-sm text-ink2">{text}</p>}</div>{actions}</div>
);
