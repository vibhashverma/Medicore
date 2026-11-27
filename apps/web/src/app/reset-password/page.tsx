'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { passwordResetConfirmSchema, passwordResetRequestSchema } from '@medicore/shared-validation';
import { ApiError, post } from '@/lib/api';
import { Button, ErrorBox, Input } from '@/components/ui';

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const req = useForm<z.infer<typeof passwordResetRequestSchema>>({ resolver: zodResolver(passwordResetRequestSchema) });
  const conf = useForm<z.infer<typeof passwordResetConfirmSchema>>({ resolver: zodResolver(passwordResetConfirmSchema) });

  const request = req.handleSubmit(async (v) => {
    setError(null);
    try { const r = await post<{ sandboxToken?: string }>('/auth/password-reset/request', v); setSent(true); if (r.sandboxToken) { setToken(r.sandboxToken); conf.setValue('token', r.sandboxToken); } } catch (e) { setError(e as ApiError); }
  });
  const confirm = conf.handleSubmit(async (v) => {
    setError(null);
    try { await post('/auth/password-reset/confirm', v); setDone(true); } catch (e) { setError(e as ApiError); }
  });

  return (
    <main id="main" className="mx-auto max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold text-brand-900">Reset password</h1>
      {done ? <p role="status" className="rounded-md bg-green-50 p-4">Password updated. <Link className="text-brand-700 underline" href="/login">Sign in</Link></p> : (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
          {error && <ErrorBox error={error} />}
          {!sent ? (
            <form onSubmit={request} noValidate className="space-y-4"><Input label="Account email" type="email" error={req.formState.errors.email?.message} {...req.register('email')} /><Button type="submit" className="w-full" loading={req.formState.isSubmitting}>Send reset instructions</Button></form>
          ) : (
            <form onSubmit={confirm} noValidate className="space-y-4">
              <p className="text-sm text-slate-600">If the account exists, instructions were sent. {token && <span className="block rounded bg-amber-50 p-2 text-amber-900">Sandbox mode: no email is sent, the token was filled in for you.</span>}</p>
              <Input label="Reset token" error={conf.formState.errors.token?.message} {...conf.register('token')} />
              <Input label="New password" type="password" autoComplete="new-password" error={conf.formState.errors.password?.message} {...conf.register('password')} />
              <Button type="submit" className="w-full" loading={conf.formState.isSubmitting}>Set new password</Button>
            </form>
          )}
          <p className="text-center text-sm"><Link className="text-brand-700 underline" href="/login">Back to sign in</Link></p>
        </div>
      )}
    </main>
  );
}
