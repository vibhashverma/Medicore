'use client';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useToast } from '@/components/ui';
import { ApiError } from './api';

/** Mutation with consistent toasts + cache invalidation. Errors surface the server message and request ID. */
export function useAction<TIn, TOut>(fn: (v: TIn) => Promise<TOut>, opts: { ok?: string; invalidate?: QueryKey[]; onSuccess?: (o: TOut) => void } = {}) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation<TOut, ApiError, TIn>({
    mutationFn: fn,
    onSuccess: (o) => { opts.invalidate?.forEach((k) => qc.invalidateQueries({ queryKey: k })); if (opts.ok) toast('ok', opts.ok); opts.onSuccess?.(o); },
    onError: (e) => toast('err', e.status === 409 ? e.message : `${e.message}${e.requestId ? ` (ref ${e.requestId.slice(0, 8)})` : ''}`),
  });
}

/** Map server-side validation details onto react-hook-form fields. */
export const applyServerErrors = (e: ApiError, setError: (name: any, err: { message: string }) => void) =>
  e.details?.forEach((d) => d.path && setError(d.path, { message: d.message }));
