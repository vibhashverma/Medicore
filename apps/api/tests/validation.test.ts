import { describe, expect, it } from 'vitest';
import { patientCreateSchema } from '@medicore/shared-validation';

describe('shared validation: blank optional form fields', () => {
  const base = { firstName: 'A', lastName: 'B', dateOfBirth: '1990-01-01', sex: 'other' as const };
  it('treats empty strings from HTML forms as absent', () => {
    const r = patientCreateSchema.parse({ ...base, email: '', phone: '', address: '' });
    expect(r.email).toBeUndefined(); expect(r.phone).toBeUndefined(); expect(r.address).toBeUndefined();
  });
  it('still rejects a malformed value that is present', () => {
    expect(patientCreateSchema.safeParse({ ...base, email: 'nope' }).success).toBe(false);
    expect(patientCreateSchema.safeParse({ ...base, phone: 'abc' }).success).toBe(false);
  });
});
