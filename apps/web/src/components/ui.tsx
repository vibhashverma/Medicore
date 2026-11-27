'use client';
import { createContext, forwardRef, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ApiError } from '@/lib/api';

export const cx = (...c: (string | false | undefined | null)[]) => c.filter(Boolean).join(' ');

// ---------- buttons ----------
const VARIANT = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300',
  secondary: 'bg-white text-slate-800 border border-slate-300 hover:bg-slate-100 disabled:text-slate-400',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-slate-300',
  ghost: 'text-brand-700 hover:bg-brand-50',
};
export function Button({ variant = 'primary', loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT; loading?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || loading} aria-busy={loading || undefined}
      className={cx('inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed', VARIANT[variant], className)}>
      {loading && <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
}

// ---------- form fields (label + visible, announced error) ----------
interface FieldWrap { label: string; error?: string; hint?: string }
function Wrap({ label, error, hint, id, children }: FieldWrap & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">{label}</label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="text-xs text-slate-500">{hint}</p>}
      {error && <p id={`${id}-err`} role="alert" className="text-xs font-medium text-red-700">{error}</p>}
    </div>
  );
}
const inputCls = (e?: string) => cx('block w-full rounded-md border bg-white px-3 py-2 text-sm shadow-sm', e ? 'border-red-500' : 'border-slate-300');

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldWrap>(function Input({ label, error, hint, ...p }, ref) {
  const id = useId();
  return <Wrap label={label} error={error} hint={hint} id={id}><input ref={ref} id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} {...p} className={inputCls(error)} /></Wrap>;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & FieldWrap>(function Select({ label, error, hint, children, ...p }, ref) {
  const id = useId();
  return <Wrap label={label} error={error} hint={hint} id={id}><select ref={ref} id={id} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...p} className={inputCls(error)}>{children}</select></Wrap>;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & FieldWrap>(function Textarea({ label, error, hint, ...p }, ref) {
  const id = useId();
  return <Wrap label={label} error={error} hint={hint} id={id}><textarea ref={ref} id={id} rows={3} aria-invalid={!!error} aria-describedby={error ? `${id}-err` : undefined} {...p} className={inputCls(error)} /></Wrap>;
});

// ---------- layout bits ----------
export const Card = ({ title, actions, children, className }: { title?: string; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cx('rounded-lg border border-slate-200 bg-white shadow-sm', className)}>
    {(title || actions) && <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3"><h2 className="text-base font-semibold">{title}</h2>{actions}</header>}
    <div className="p-4">{children}</div>
  </section>
);
export const PageHeader = ({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-bold text-brand-900">{title}</h1>{subtitle && <p className="text-sm text-slate-600">{subtitle}</p>}</div>
    {actions}
  </div>
);

const TONE: Record<string, string> = {
  green: 'bg-green-100 text-green-800', red: 'bg-red-100 text-red-800', amber: 'bg-amber-100 text-amber-900', blue: 'bg-blue-100 text-blue-800', slate: 'bg-slate-200 text-slate-800',
};
const STATUS_TONE: Record<string, string> = {
  completed: 'green', validated: 'green', paid_simulated: 'green', sent: 'green', active: 'green', synced: 'green', done: 'green', granted: 'green', success: 'green',
  cancelled: 'slate', void: 'slate', revoked: 'slate', discontinued: 'slate', removed: 'slate', inactive: 'slate',
  failed: 'red', no_show: 'red', rejected: 'red', denied: 'red', failure: 'red',
  scheduled: 'blue', confirmed: 'blue', issued: 'blue', ordered: 'blue', draft: 'amber', pending: 'amber', waiting: 'amber', offered: 'amber', checked_in: 'amber', in_progress: 'amber', in_analysis: 'amber', collected: 'amber', received: 'amber', resulted: 'amber', open: 'amber', queued: 'amber', running: 'amber',
};
export const Badge = ({ value }: { value: string }) => <span className={cx('inline-block rounded-full px-2 py-0.5 text-xs font-semibold', TONE[STATUS_TONE[value] ?? 'slate'])}>{value.replace(/_/g, ' ')}</span>;

// ---------- async states ----------
export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <div role="status" aria-live="polite" className="flex items-center gap-2 p-6 text-sm text-slate-600"><span className="h-4 w-4 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" aria-hidden />{label}</div>
);
export const Empty = ({ children = 'Nothing to show yet.' }: { children?: ReactNode }) => <p className="p-6 text-center text-sm text-slate-500">{children}</p>;
export function ErrorBox({ error, retry }: { error: unknown; retry?: () => void }) {
  const e = error instanceof ApiError ? error : null;
  return (
    <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-900">
      <p className="font-semibold">{e?.message ?? 'Something went wrong.'}</p>
      {e?.details?.map((d, i) => <p key={i}>{d.path}: {d.message}</p>)}
      {e?.requestId && <p className="mt-1 text-xs text-red-700">Reference: {e.requestId}</p>}
      {retry && <Button variant="secondary" className="mt-2" onClick={retry}>Try again</Button>}
    </div>
  );
}
/** Standard wrapper for a react-query result: loading / error / empty / content. */
export function Async<T>({ q, empty, children }: { q: { isLoading: boolean; error: unknown; data: T | undefined; refetch: () => unknown }; empty?: (d: T) => boolean; children: (d: T) => ReactNode }) {
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} retry={() => q.refetch()} />;
  if (q.data === undefined) return null;
  if (empty?.(q.data)) return <Empty />;
  return <>{children(q.data)}</>;
}

// ---------- table ----------
export function Table({ head, children, caption }: { head: string[]; children: ReactNode; caption: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500"><tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className, title }: { children?: ReactNode; className?: string; title?: string }) => <td title={title} className={cx("px-3 py-2 align-top", className)}>{children}</td>;

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pagination" className="mt-3 flex items-center justify-between text-sm text-slate-600">
      <span>{total} result{total === 1 ? '' : 's'} · page {page} of {pages}</span>
      <span className="flex gap-2"><Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button><Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</Button></span>
    </nav>
  );
}

// ---------- modal (focus-trapped, Esc closes) ----------
export function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input,select,textarea,button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('a,button,input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">{title}</h2><Button variant="ghost" aria-label="Close dialog" onClick={onClose}>✕</Button></div>
        {children}
      </div>
    </div>
  );
}

// ---------- toasts ----------
interface Toast { id: number; kind: 'ok' | 'err'; text: string }
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = (kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, kind, text }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 5000);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" role="status" className="fixed bottom-4 right-4 z-[60] space-y-2">
        {items.map((t) => <div key={t.id} className={cx('max-w-sm rounded-md px-4 py-2 text-sm shadow-lg', t.kind === 'ok' ? 'bg-green-700 text-white' : 'bg-red-700 text-white')}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}

export const fmt = (iso?: string | null, tz?: string) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: tz }) : '—';
export const money = (cents: number | string, cur = 'USD') => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur }).format(Number(cents) / 100);
