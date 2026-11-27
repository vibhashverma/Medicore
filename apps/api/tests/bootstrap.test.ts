import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, closeDb, runBootstrapReset } from './helpers';
import { bootstrapAdmin } from '../src/db/bootstrap-admin';

beforeAll(runBootstrapReset);
afterAll(closeDb);

describe('first-administrator bootstrap (fresh production database)', () => {
  it('creates one working admin on an empty database, rejects weak passwords, and is a no-op the second time', async () => {
    await expect(bootstrapAdmin('first@admin.test', 'weak')).rejects.toThrow(/Password rejected/);
    expect(await bootstrapAdmin('first@admin.test', 'Str0ng-Initial-Pass')).toBe('created');
    expect(await bootstrapAdmin('second@admin.test', 'Str0ng-Initial-Pass')).toBe('exists');
    const r = await api().post('/api/v1/auth/login').send({ email: 'first@admin.test', password: 'Str0ng-Initial-Pass' });
    expect(r.status).toBe(200); expect(r.body.data.user.roles).toEqual(['admin']);
    expect((await api().post('/api/v1/auth/login').send({ email: 'second@admin.test', password: 'Str0ng-Initial-Pass' })).status).toBe(401);
  });
});
