export const ROLES = ['patient', 'receptionist', 'doctor', 'nurse', 'lab_technician', 'billing_officer', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'patient.self', 'patient.register', 'patient.read', 'patient.read_minimal', 'patient.update',
  'staff.manage', 'department.manage', 'department.read', 'provider.read', 'schedule.manage',
  'appointment.book', 'appointment.read', 'appointment.manage', 'appointment.own',
  'waitlist.manage',
  'encounter.manage', 'encounter.read', 'encounter.support',
  'diagnosis.write', 'diagnosis.read',
  'prescription.write', 'prescription.read',
  'lab.order', 'lab.read', 'lab.process', 'lab.validate',
  'billing.manage', 'billing.read',
  'consent.self', 'consent.record',
  'audit.read', 'audit.read_own',
  'analytics.read', 'fhir.exchange', 'admin.jobs', 'notification.read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  patient: ['patient.self', 'appointment.own', 'consent.self', 'audit.read_own', 'notification.read', 'encounter.read', 'diagnosis.read', 'prescription.read', 'lab.read', 'billing.read', 'provider.read', 'department.read'],
  receptionist: ['patient.register', 'patient.read_minimal', 'patient.update', 'appointment.book', 'appointment.read', 'appointment.manage', 'waitlist.manage', 'consent.record', 'provider.read', 'department.read', 'analytics.read'],
  doctor: ['patient.read', 'appointment.read', 'appointment.manage', 'encounter.manage', 'encounter.read', 'diagnosis.write', 'diagnosis.read', 'prescription.write', 'prescription.read', 'lab.order', 'lab.read', 'provider.read', 'department.read', 'analytics.read', 'fhir.exchange'],
  nurse: ['patient.read', 'appointment.read', 'encounter.support', 'encounter.read', 'diagnosis.read', 'prescription.read', 'lab.read', 'provider.read', 'department.read'],
  lab_technician: ['lab.read', 'lab.process', 'lab.validate', 'patient.read_minimal', 'department.read', 'provider.read', 'analytics.read'],
  billing_officer: ['billing.manage', 'billing.read', 'patient.read_minimal', 'department.read', 'provider.read', 'analytics.read'],
  admin: ['staff.manage', 'department.manage', 'department.read', 'provider.read', 'schedule.manage', 'patient.read_minimal', 'appointment.read', 'appointment.manage', 'appointment.book', 'billing.read', 'audit.read', 'analytics.read', 'fhir.exchange', 'admin.jobs', 'notification.read'],
};

export const CONSENT_SCOPES = ['treatment', 'lab', 'billing', 'fhir_share'] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];

// ---- explicit state machines (single source of truth for API + UI) ----
export type Transitions<S extends string> = Record<S, S[]>;

export const APPOINTMENT_TRANSITIONS: Transitions<string> = {
  scheduled: ['confirmed', 'checked_in', 'cancelled', 'no_show'],
  confirmed: ['checked_in', 'cancelled', 'no_show'],
  checked_in: ['in_progress', 'cancelled'],
  in_progress: ['completed'],
  completed: [], cancelled: [], no_show: [],
};
export const ENCOUNTER_TRANSITIONS: Transitions<string> = {
  open: ['in_progress', 'cancelled'], in_progress: ['completed', 'cancelled'], completed: [], cancelled: [],
};
export const PRESCRIPTION_TRANSITIONS: Transitions<string> = {
  draft: ['active', 'cancelled'], active: ['completed', 'discontinued', 'cancelled'], completed: [], cancelled: [], discontinued: [],
};
export const LAB_TRANSITIONS: Transitions<string> = {
  ordered: ['collected', 'cancelled'], collected: ['received', 'rejected'], received: ['in_analysis', 'rejected'],
  in_analysis: ['resulted'], resulted: ['validated'], validated: [], rejected: [], cancelled: [],
};
export const INVOICE_TRANSITIONS: Transitions<string> = {
  draft: ['issued', 'void'], issued: ['paid_simulated', 'void'], paid_simulated: [], void: [],
};

export function canTransition(map: Transitions<string>, from: string, to: string): boolean {
  return (map[from] ?? []).includes(to);
}

export interface ApiError { error: { code: string; message: string; requestId?: string; details?: unknown } }
export interface Paginated<T> { data: T[]; meta: { page: number; pageSize: number; total: number } }
