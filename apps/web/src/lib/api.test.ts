import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, qs } from './api';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'x-request-id': 'hdr-req' } });

describe('api client', () => {
  const fetchMock = vi.fn();
  beforeEach(() => { vi.stubGlobal('fetch', fetchMock); fetchMock.mockReset(); document.cookie = 'mc_csrf=csrf-token-123; path=/'; });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends cookies and the CSRF header on mutations but not on reads', async () => {
    fetchMock.mockResolvedValue(json(200, { data: 1 }));
    await api('/x');
    await api('/x', { method: 'POST', body: { a: 1 } });
    const [, get] = fetchMock.mock.calls[0]; const [, post] = fetchMock.mock.calls[1];
    expect(get.credentials).toBe('include'); expect(get.headers['x-csrf-token']).toBeUndefined();
    expect(post.headers['x-csrf-token']).toBe('csrf-token-123');
    expect(post.headers['Content-Type']).toBe('application/json');
  });

  it('turns API errors into ApiError with code, request id and field details', async () => {
    fetchMock.mockResolvedValue(json(400, { error: { code: 'VALIDATION_ERROR', message: 'bad', requestId: 'r-1', details: [{ path: 'email', message: 'Invalid' }] } }));
    const e = await api('/x', { method: 'POST', body: {} }).catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 400, code: 'VALIDATION_ERROR', requestId: 'r-1', details: [{ path: 'email', message: 'Invalid' }] });
  });

  it('refreshes once on 401 and retries the original request', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: { code: 'INVALID_TOKEN', message: 'expired' } }))
      .mockResolvedValueOnce(json(200, { data: {} })) // refresh
      .mockResolvedValueOnce(json(200, { data: 'ok' }));
    const r = await api<{ data: string }>('/secure');
    expect(r.data).toBe('ok');
    expect(fetchMock.mock.calls[1][0]).toContain('/auth/refresh');
  });

  it('does not loop when refresh fails: surfaces the 401', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { error: { code: 'INVALID_TOKEN', message: 'expired' } })).mockResolvedValueOnce(json(401, { error: { code: 'X', message: 'no' } }));
    await expect(api('/secure')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('maps network failures to a friendly error with no internals', async () => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed ECONNREFUSED 10.0.0.1'));
    const e = (await api('/x').catch((x: unknown) => x)) as { code: string; message: string };
    expect(e.code).toBe('NETWORK'); expect(e.message).not.toMatch(/ECONNREFUSED|10\.0/);
  });

  it('qs skips empty values', () => {
    expect(qs({ a: 1, b: '', c: undefined, d: 'x y' })).toBe('?a=1&d=x+y');
    expect(qs({})).toBe('');
  });
});
