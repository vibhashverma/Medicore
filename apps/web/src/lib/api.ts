import { CSRF_COOKIE, CSRF_HEADER } from '@medicore/shared-config';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public requestId?: string, public details?: { path: string; message: string }[]) {
    super(message);
  }
}

const BASE = '/api/v1';

function csrfToken(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.cookie.split('; ').find((c) => c.startsWith(`${CSRF_COOKIE}=`))?.split('=')[1];
}

let refreshing: Promise<boolean> | null = null;
/** One shared refresh at a time, so parallel 401s do not rotate the token twice (which would look like token theft). */
async function refresh(): Promise<boolean> {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', [CSRF_HEADER]: csrfToken() ?? '' }, body: '{}' })
    .then((r) => r.ok).catch(() => false).finally(() => { setTimeout(() => { refreshing = null; }, 0); });
  return refreshing;
}

export interface Page<T> { data: T[]; meta: { page: number; pageSize: number; total: number } }

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; idempotencyKey?: string; retry?: boolean } = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers[CSRF_HEADER] = csrfToken() ?? '';
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { method, credentials: 'include', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Check your connection and try again.');
  }
  if (res.status === 401 && opts.retry !== false && !path.startsWith('/auth/')) {
    if (await refresh()) return api<T>(path, { ...opts, retry: false });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json?.error;
    throw new ApiError(res.status, e?.code ?? 'ERROR', e?.message ?? 'Something went wrong', e?.requestId ?? res.headers.get('x-request-id') ?? undefined, e?.details);
  }
  return json as T;
}

export const get = <T,>(path: string) => api<T>(path).then((r: any) => r.data as T);
export const list = <T,>(path: string) => api<Page<T>>(path);
export const post = <T,>(path: string, body?: unknown, idempotencyKey?: string) => api<{ data: T }>(path, { method: 'POST', body: body ?? {}, idempotencyKey }).then((r) => r.data);

export const qs = (o: Record<string, string | number | undefined | null>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); });
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now() + Math.random()));
