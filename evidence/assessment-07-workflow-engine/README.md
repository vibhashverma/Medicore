# Assessment 07 - Appointment & care workflow engine

**Status:** Implemented and verified locally.

## Implemented
- Provider weekly schedules with IANA time zones + time-off, slot generation, booking validation (future, working hours, availability), DB-enforced conflict prevention (provider and patient), cancel, atomic reschedule, waiting list with automatic offer on cancellation (job), encounter lifecycle, prescription and lab state machines with illegal transitions rejected (409), duplicate-request protection, retry-safe jobs.

## Demonstrate
UI: Appointments / Waiting list / Encounters pages. Tests: `workflow.test.ts`, `incidents.test.ts`.

## Evidence in this folder
- `../assessment-12-testing-security/api-test-run.txt`; `../capstone/live-demo-transcript.md` (conflict)

## Known limitations / not verified
- Waiting-list *offers* are notifications only (no accept/decline -> auto-book flow). No recurring-series appointments. DST edge cases rely on Luxon and are only lightly tested.
