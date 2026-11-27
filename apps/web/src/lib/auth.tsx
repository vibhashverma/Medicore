'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Role } from '@medicore/shared-types';
import { ApiError, api, get, post } from './api';

export interface Me { id: string; email: string; roles: Role[]; permissions: string[]; staffId?: string; patientId?: string; displayName: string }

interface Ctx { user: Me | null; loading: boolean; login: (email: string, password: string) => Promise<Me>; logout: () => Promise<void> }
const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery<Me | null>({
    queryKey: ['me'], staleTime: 60_000, retry: false,
    queryFn: async () => { try { return await get<Me>('/auth/me'); } catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; } },
  });
  const login = async (email: string, password: string) => {
    const r = await api<{ data: { user: Me } }>('/auth/login', { method: 'POST', body: { email, password } });
    // The initial /auth/me (401 -> null) may still be in flight; it must not overwrite the freshly logged-in user.
    await qc.cancelQueries({ queryKey: ['me'] });
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' }); // drop other users' cached data, keep the observed 'me' query
    qc.setQueryData(['me'], r.data.user);
    return r.data.user;
  };
  const logout = async () => { try { await post('/auth/logout'); } finally { qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' }); qc.setQueryData(['me'], null); } };
  return <AuthCtx.Provider value={{ user: q.data ?? null, loading: q.isLoading, login, logout }}>{children}</AuthCtx.Provider>;
}

export const useAuth = () => { const c = useContext(AuthCtx); if (!c) throw new Error('AuthProvider missing'); return c; };
export const hasRole = (u: Me | null, ...roles: Role[]) => !!u && u.roles.some((r) => roles.includes(r));
export const can = (u: Me | null, perm: string) => !!u && u.permissions.includes(perm);
