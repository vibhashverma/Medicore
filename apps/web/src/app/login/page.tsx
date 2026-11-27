'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { loginSchema } from '@medicore/shared-validation';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Button, ErrorBox, Input } from '@/components/ui';

type F = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [error, setError] = useState<ApiError | null>(null);
  // Until hydrated, a native submit would put credentials in the URL; keep the button disabled until JS is ready.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try { await login(v.email, v.password); router.replace('/dashboard'); } catch (e) { setError(e as ApiError); }
  });

  return (
    <main id="main" className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-6">
      <h1 className="mb-1 text-3xl font-bold text-brand-900">MediCore</h1>
      <p className="mb-6 text-sm text-slate-600">Hospital operations platform — demonstration with synthetic data only.</p>
      <form method="post" action="/login" onSubmit={onSubmit} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm" aria-label="Sign in">
        {error && (error.status === 401 ? <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900">{error.message}</div> : <ErrorBox error={error} />)}
        <Input label="Email" type="email" autoComplete="username" error={errors.email?.message} {...register('email')} />
        <Input label="Password" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        <Button type="submit" className="w-full" disabled={!ready} loading={isSubmitting}>Sign in</Button>
        <p className="text-center text-sm"><Link className="text-brand-700 underline" href="/register">Create a patient account</Link> · <Link className="text-brand-700 underline" href="/reset-password">Forgot password?</Link></p>
      </form>
    </main>
  );
}
