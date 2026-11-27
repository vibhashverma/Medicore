import { z } from 'zod';

export const uuid = z.string().uuid();
const isoDate = z.string().datetime({ offset: true });
const name = z.string().trim().min(1).max(80);
const phone = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Invalid phone number');

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const loginSchema = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) });
export const passwordSchema = z.string().min(10, 'At least 10 characters').max(128)
  .refine((p) => /[a-z]/.test(p) && /[A-Z]/.test(p) && /[0-9]/.test(p), 'Needs upper, lower and a digit');
export const registerPatientAccountSchema = z.object({
  email: z.string().email().max(200), password: passwordSchema,
  firstName: name, lastName: name, dateOfBirth: z.string().date(), sex: z.enum(['female', 'male', 'other', 'unknown']),
});
export const passwordResetRequestSchema = z.object({ email: z.string().email() });
export const passwordResetConfirmSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });

/** HTML forms send '' for an untouched optional field; treat that as absent instead of failing validation. */
const blankToUndefined = <T extends z.ZodTypeAny>(s: T) => z.union([z.literal(''), s]).optional().transform((v) => (v === '' ? undefined : (v as z.infer<T> | undefined)));

export const patientCreateSchema = z.object({
  firstName: name, lastName: name, dateOfBirth: z.string().date(),
  sex: z.enum(['female', 'male', 'other', 'unknown']),
  phone: blankToUndefined(phone), email: blankToUndefined(z.string().email()),
  address: blankToUndefined(z.string().trim().max(300)), medicalHistory: blankToUndefined(z.string().max(5000)),
});
export const patientUpdateSchema = patientCreateSchema.partial().extend({ status: z.enum(['active', 'inactive', 'deceased']).optional() })
  .refine((o) => Object.keys(o).length > 0, 'No fields to update');
export const patientQuery = pagination.extend({ q: z.string().trim().max(80).optional(), status: z.enum(['active', 'inactive', 'deceased']).optional() });

export const departmentSchema = z.object({ code: z.string().trim().min(2).max(10).toUpperCase(), name: z.string().trim().min(2).max(80) });
export const staffCreateSchema = z.object({
  email: z.string().email(), password: passwordSchema, firstName: name, lastName: name,
  staffType: z.enum(['doctor', 'nurse', 'lab_technician', 'billing_officer', 'receptionist', 'admin']),
  departmentId: uuid.optional(), licenseNo: z.string().max(40).optional(),
  specialty: z.string().max(80).optional(), timezone: z.string().max(60).optional(),
});
export const scheduleSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
}).refine((s) => s.endTime > s.startTime, 'endTime must be after startTime');

export const appointmentCreateSchema = z.object({
  patientId: uuid, providerId: uuid, startAt: isoDate, durationMinutes: z.number().int().min(5).max(240).optional(),
  reason: z.string().trim().max(300).optional(),
});
export const appointmentRescheduleSchema = z.object({ startAt: isoDate, durationMinutes: z.number().int().min(5).max(240).optional() });
export const appointmentCancelSchema = z.object({ reason: z.string().trim().max(300).optional() });
export const waitlistSchema = z.object({ patientId: uuid, providerId: uuid, earliestAt: isoDate, latestAt: isoDate })
  .refine((w) => w.latestAt > w.earliestAt, 'latestAt must be after earliestAt');

export const encounterCreateSchema = z.object({ patientId: uuid, appointmentId: uuid.optional(), providerId: uuid.optional(), chiefComplaint: z.string().max(300).optional() });
export const noteSchema = z.object({ body: z.string().trim().min(1).max(5000) });
export const observationSchema = z.object({
  code: z.string().trim().min(1).max(30), display: z.string().trim().min(1).max(80),
  value: z.number().finite(), unit: z.string().trim().min(1).max(20),
});
export const diagnosisSchema = z.object({ code: z.string().trim().regex(/^[A-Z][0-9A-Z.]{1,9}$/, 'Use an ICD-style code'), description: z.string().trim().min(2).max(200) });
export const prescriptionSchema = z.object({
  medication: z.string().trim().min(2).max(100),
  doseValue: z.number().positive().max(100000),
  doseUnit: z.enum(['mg', 'g', 'mcg', 'ml', 'units', 'tablet']),
  frequency: z.enum(['once_daily', 'twice_daily', 'three_times_daily', 'four_times_daily', 'weekly', 'as_needed']),
  durationDays: z.number().int().min(1).max(365),
});

export const labOrderSchema = z.object({ encounterId: uuid, testCode: z.string().trim().min(2).max(20).toUpperCase(), testName: z.string().trim().min(2).max(100) });
export const labResultSchema = z.object({
  analyte: z.string().trim().min(1).max(60), value: z.number().finite(), unit: z.string().trim().min(1).max(20),
  refLow: z.number().finite().optional(), refHigh: z.number().finite().optional(),
}).refine((r) => r.refLow === undefined || r.refHigh === undefined || r.refLow <= r.refHigh, 'refLow must be <= refHigh');

export const invoiceCreateSchema = z.object({ patientId: uuid, encounterId: uuid.optional(), items: z.array(z.object({
  description: z.string().trim().min(1).max(200), quantity: z.number().int().min(1).max(1000), unitCents: z.number().int().min(0).max(100_000_000),
})).min(1).max(100) });

export const consentSchema = z.object({ scope: z.enum(['treatment', 'lab', 'billing', 'fhir_share']) });
export const auditQuery = pagination.extend({ action: z.string().max(60).optional(), patientId: uuid.optional(), actorId: uuid.optional(), outcome: z.enum(['success', 'denied', 'failure']).optional() });
