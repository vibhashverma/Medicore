'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { registerPatientAccountSchema } from '@medicore/shared-validation';
import { ApiError, post } from '@/lib/api';
import { applyServerErrors } from '@/lib/hooks';
import { Button, ErrorBox, Input, Select } from '@/components/ui';

type F = z.infer<typeof registerPatientAccountSchema>;

export default function RegisterPage() {
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<F>({ resolver: zodResolver(registerPatientAccountSchema), defaultValues: { sex: 'unknown' } });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try { const r = await post<{ mrn: string }>('/auth/register', v); setDone(r.mrn); } catch (e) { setError(e as ApiError); applyServerErrors(e as ApiError, setField); }
  });

  if (done) {
    return <main id="main" className="mx-auto max-w-md p-6"><div role="status" className="rounded-lg border border-green-300 bg-green-50 p-5"><h1 className="text-xl font-bold">Account created</h1><p className="mt-2 text-sm">Your medical record number is <strong>{done}</strong>.</p><Link className="mt-4 inline-block text-brand-700 underline" href="/login">Continue to sign in</Link></div></main>;
  }
  return (
    <main id="main" className="mx-auto max-w-md p-6">
      <h1 className="mb-4 text-2xl font-bold text-brand-900">Create a patient account</h1>
      <form method="post" action="/register" onSubmit={onSubmit} noValidate className="space-y-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
        {error && <ErrorBox error={error} />}
        <div className="grid grid-cols-2 gap-3"><Input label="First name" error={errors.firstName?.message} {...register('firstName')} /><Input label="Last name" error={errors.lastName?.message} {...register('lastName')} /></div>
        <Input label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        <Input label="Password" type="password" autoComplete="new-password" hint="At least 10 characters with upper, lower and a digit" error={errors.password?.message} {...register('password')} />
        <Input label="Date of birth" type="date" error={errors.dateOfBirth?.message} {...register('dateOfBirth')} />
        <Select label="Sex" error={errors.sex?.message} {...register('sex')}><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option><option value="unknown">Prefer not to say</option></Select>
        <Button type="submit" className="w-full" disabled={!ready} loading={isSubmitting}>Create account</Button>
        <p className="text-center text-sm"><Link className="text-brand-700 underline" href="/login">Back to sign in</Link></p>
      </form>
    </main>
  );
}
