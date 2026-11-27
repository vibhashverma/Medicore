import { z } from 'zod';

/** Minimal FHIR R4 subset: Patient, Appointment, Encounter, Observation. Synthetic data only. */
const SYSTEM_MRN = 'urn:medicore:mrn';

export const fhirPatientSchema = z.object({
  resourceType: z.literal('Patient'),
  id: z.string().min(1).max(64).optional(),
  identifier: z.array(z.object({ system: z.string().optional(), value: z.string() })).optional(),
  active: z.boolean().optional(),
  name: z.array(z.object({ family: z.string().min(1).max(80), given: z.array(z.string().min(1).max(80)).min(1) })).min(1),
  gender: z.enum(['male', 'female', 'other', 'unknown']),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  telecom: z.array(z.object({ system: z.enum(['phone', 'email', 'sms', 'fax', 'url', 'pager', 'other']), value: z.string().max(200) })).optional(),
});
export type FhirPatient = z.infer<typeof fhirPatientSchema>;

export const fhirObservationSchema = z.object({
  resourceType: z.literal('Observation'),
  id: z.string().optional(),
  status: z.enum(['registered', 'preliminary', 'final', 'amended', 'cancelled']),
  code: z.object({ coding: z.array(z.object({ code: z.string(), display: z.string().optional(), system: z.string().optional() })).min(1) }),
  subject: z.object({ reference: z.string().regex(/^Patient\/[\w-]+$/) }),
  valueQuantity: z.object({ value: z.number().finite(), unit: z.string() }),
});

export const SUPPORTED_TYPES = ['Patient', 'Appointment', 'Encounter', 'Observation'] as const;
export type ResourceType = (typeof SUPPORTED_TYPES)[number];

export const toFhirPatient = (p: any) => ({
  resourceType: 'Patient', id: p.id, identifier: [{ system: SYSTEM_MRN, value: p.mrn }], active: p.status === 'active',
  name: [{ family: p.last_name, given: [p.first_name] }], gender: p.sex, birthDate: String(p.date_of_birth).slice(0, 10),
  telecom: [...(p.phone ? [{ system: 'phone', value: p.phone }] : []), ...(p.email ? [{ system: 'email', value: p.email }] : [])],
});

const APPT_STATUS: Record<string, string> = { scheduled: 'booked', confirmed: 'booked', checked_in: 'arrived', in_progress: 'arrived', completed: 'fulfilled', cancelled: 'cancelled', no_show: 'noshow' };
export const toFhirAppointment = (a: any) => ({
  resourceType: 'Appointment', id: a.id, status: APPT_STATUS[a.status] ?? 'proposed',
  start: new Date(a.start_at).toISOString(), end: new Date(a.end_at).toISOString(),
  participant: [{ actor: { reference: `Patient/${a.patient_id}` }, status: 'accepted' }, { actor: { reference: `Practitioner/${a.provider_id}` }, status: 'accepted' }],
});

const ENC_STATUS: Record<string, string> = { open: 'planned', in_progress: 'in-progress', completed: 'finished', cancelled: 'cancelled' };
export const toFhirEncounter = (e: any) => ({
  resourceType: 'Encounter', id: e.id, status: ENC_STATUS[e.status] ?? 'unknown', class: { system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode', code: 'AMB' },
  subject: { reference: `Patient/${e.patient_id}` }, participant: [{ individual: { reference: `Practitioner/${e.provider_id}` } }],
  ...(e.started_at ? { period: { start: new Date(e.started_at).toISOString(), ...(e.completed_at ? { end: new Date(e.completed_at).toISOString() } : {}) } } : {}),
});

export const toFhirObservation = (o: any) => ({
  resourceType: 'Observation', id: o.id, status: 'final',
  code: { coding: [{ system: 'urn:medicore:observation', code: o.code, display: o.display }] },
  subject: { reference: `Patient/${o.patient_id}` },
  ...(o.encounter_id ? { encounter: { reference: `Encounter/${o.encounter_id}` } } : {}),
  effectiveDateTime: new Date(o.recorded_at).toISOString(), valueQuantity: { value: Number(o.value_num), unit: o.unit },
});

/** FHIR Patient -> MediCore columns (inbound). Throws ZodError on invalid resources. */
export function fromFhirPatient(input: unknown) {
  const r = fhirPatientSchema.parse(input);
  const n = r.name[0];
  return {
    remoteId: r.id ?? r.identifier?.[0]?.value, firstName: n.given[0], lastName: n.family, sex: r.gender, dateOfBirth: r.birthDate,
    phone: r.telecom?.find((t) => t.system === 'phone')?.value ?? null, email: r.telecom?.find((t) => t.system === 'email')?.value ?? null,
  };
}
