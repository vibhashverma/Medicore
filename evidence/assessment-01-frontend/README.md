# Assessment 01 - Healthcare role-based frontend

**Status:** Implemented and verified locally (unit + browser E2E). Demo recording not produced.

## Implemented
- Next.js App Router UI with separate experiences: patient (appointments, records, consent, access history, notifications), receptionist (patients, scheduling, waiting list), doctor (schedule, encounter workspace: notes/vitals/diagnoses/prescriptions/lab orders), nurse (care-team patients, vitals/notes), lab (queue, result entry/validation), billing (invoices, simulated payment), admin (staff, departments, roles, audit, system/FHIR/failed jobs), reports.
- Role-aware navigation + page gates; **all enforcement is also server-side**. Clinical data appears only with relationship + consent (the UI explains why it is hidden).
- Loading/empty/error states, field-level validation (shared Zod schemas), toasts, accessible forms (labels, `aria-invalid`, `role=alert`), focus-trapped dialogs, skip link, keyboard-operable controls, responsive layout (mobile screenshot).

## Demonstrate
`npm run dev:web` (+ API) and sign in as each seed user. Automated: `npx playwright test` in `apps/web`.

## Evidence in this folder
- `*.png` - screenshots per role/page (captured from a real session) and `responsive-mobile-patient-dashboard.png`
- `web-unit-tests.txt` - 19 tests (Vitest + React Testing Library)
- `e2e-run.txt` - 15 Playwright tests (7-role navigation matrix, role gate, login errors, booking, cross-patient, consent, encounter lifecycle, audit)

## Known limitations / not verified
- No screen recording (mp4) yet. Accessibility is unit/E2E-tested but not audited with axe or a screen reader. No i18n. The Next.js dev-mode indicator appears in screenshots.
