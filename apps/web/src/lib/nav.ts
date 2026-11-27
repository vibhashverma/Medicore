import type { Role } from '@medicore/shared-types';

export interface NavItem { href: string; label: string; roles: Role[] }

/** UI-level navigation per role. This only hides links: the API enforces every permission server-side. */
export const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Dashboard', roles: ['patient', 'receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'] },
  // patient
  { href: '/my/appointments', label: 'My appointments', roles: ['patient'] },
  { href: '/my/records', label: 'My records', roles: ['patient'] },
  { href: '/my/consents', label: 'Consent', roles: ['patient'] },
  { href: '/my/access-history', label: 'Who viewed my record', roles: ['patient'] },
  { href: '/my/notifications', label: 'Notifications', roles: ['patient'] },
  // front desk
  { href: '/patients', label: 'Patients', roles: ['receptionist', 'doctor', 'nurse', 'admin'] },
  { href: '/appointments', label: 'Appointments', roles: ['receptionist', 'doctor', 'nurse', 'admin'] },
  { href: '/waiting-list', label: 'Waiting list', roles: ['receptionist'] },
  // clinical
  { href: '/encounters', label: 'Encounters', roles: ['doctor', 'nurse'] },
  // lab, billing
  { href: '/lab', label: 'Lab queue', roles: ['lab_technician'] },
  { href: '/billing', label: 'Invoices', roles: ['billing_officer'] },
  // reporting & admin
  { href: '/reports', label: 'Reports', roles: ['receptionist', 'doctor', 'lab_technician', 'billing_officer', 'admin'] },
  { href: '/admin/staff', label: 'Staff & departments', roles: ['admin'] },
  { href: '/admin/audit', label: 'Audit logs', roles: ['admin'] },
  { href: '/admin/system', label: 'System & FHIR', roles: ['admin'] },
];

export const navFor = (roles: Role[]) => NAV.filter((n) => n.roles.some((r) => roles.includes(r)));

export const ROLE_LABEL: Record<Role, string> = {
  patient: 'Patient', receptionist: 'Receptionist', doctor: 'Doctor', nurse: 'Nurse', lab_technician: 'Laboratory technician', billing_officer: 'Billing officer', admin: 'Administrator',
};
