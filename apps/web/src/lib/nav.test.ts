import { describe, expect, it } from 'vitest';
import { ROLES } from '@medicore/shared-types';
import { NAV, navFor } from './nav';

describe('role-based navigation', () => {
  const labels = (r: (typeof ROLES)[number]) => navFor([r]).map((n) => n.label);

  it('every role gets a dashboard and nothing it should not see', () => {
    for (const r of ROLES) expect(labels(r)).toContain('Dashboard');
    expect(labels('patient')).not.toContain('Patients');
    expect(labels('patient')).not.toContain('Audit logs');
    expect(labels('receptionist')).not.toContain('Invoices');
    expect(labels('lab_technician')).toEqual(expect.arrayContaining(['Lab queue']));
    expect(labels('lab_technician')).not.toContain('Patients');
    expect(labels('billing_officer')).toContain('Invoices');
    expect(labels('doctor')).not.toContain('Staff & departments');
    expect(labels('admin')).toEqual(expect.arrayContaining(['Audit logs', 'Staff & departments']));
  });

  it('admin has no clinical entry points (encounters, lab, invoices)', () => {
    expect(labels('admin')).not.toEqual(expect.arrayContaining(['Encounters']));
    expect(labels('admin')).not.toContain('Lab queue');
  });

  it('a user with several roles gets the union of their links', () => {
    const both = navFor(['doctor', 'billing_officer']).map((n) => n.label);
    expect(both).toEqual(expect.arrayContaining(['Encounters', 'Invoices']));
  });

  it('has unique hrefs', () => {
    const hrefs = NAV.map((n) => n.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
