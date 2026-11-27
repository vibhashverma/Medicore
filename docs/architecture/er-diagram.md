# Database ER diagram

Source of truth: `database/migrations/*.sql`. Exact DDL dump: `evidence/assessment-03-database/schema-dump.sql`.

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
  users ||--o{ sessions : "refresh families"
  users ||--o{ password_resets : requests
  users ||--o| staff : "is a"
  users ||--o| patients : "is a (portal account)"
  departments ||--o{ staff : employs
  staff ||--o| providers : "doctor is"
  providers ||--o{ provider_schedules : "weekly windows"
  providers ||--o{ provider_time_off : "blocked periods"
  patients ||--o{ patient_care_assignments : "care team"
  staff ||--o{ patient_care_assignments : assigned
  patients ||--o{ appointments : books
  providers ||--o{ appointments : serves
  appointments ||--o| appointments : "rescheduled_from"
  patients ||--o{ waiting_list : waits
  providers ||--o{ waiting_list : for
  appointments ||--o| encounters : starts
  patients ||--o{ encounters : has
  providers ||--o{ encounters : leads
  encounters ||--o{ encounter_notes : has
  encounters ||--o{ observations : has
  encounters ||--o{ diagnoses : has
  encounters ||--o{ medication_orders : has
  encounters ||--o{ lab_orders : has
  encounters ||--o{ invoices : bills
  lab_orders ||--o{ lab_results : "composite FK (id, patient_id)"
  patients ||--o{ invoices : owes
  invoices ||--o{ invoice_items : contains
  patients ||--o{ consents : grants
  consents ||--o{ consent_history : "grant/revoke trail"
  users ||--o{ audit_logs : "actor (no FK: survives deletes)"
  patients ||--o{ notifications : receives
  patients ||--o{ fhir_sync_records : "sync state"

  appointments {
    uuid id PK
    uuid patient_id FK
    uuid provider_id FK
    timestamptz start_at
    timestamptz end_at "CHECK end > start"
    text status "CHECK state set"
    timestamptz checked_in_at
    uuid rescheduled_from FK
  }
  lab_results {
    uuid id PK
    uuid lab_order_id FK "(lab_order_id, patient_id) -> lab_orders(id, patient_id)"
    uuid patient_id
    numeric value_num
    text unit
    uuid entered_by FK
    uuid validated_by "CHECK validated_by <> entered_by"
  }
  consents {
    uuid id PK
    uuid patient_id FK
    text scope "treatment|lab|billing|fhir_share"
    text status "one ACTIVE per (patient, scope): partial unique index"
  }
  audit_logs {
    bigint id PK
    text request_id
    uuid actor_id
    text action
    uuid patient_id
    text outcome "success|denied|failure"
    jsonb meta "ids/field names only"
  }
```

## Constraints that carry business rules
| Rule | Mechanism |
|---|---|
| No overlapping live appointments for a provider **or** a patient | `EXCLUDE USING gist` (`appt_no_provider_overlap`, `appt_no_patient_overlap`) |
| A lab result can only belong to the order's patient | composite FK `lab_results(lab_order_id, patient_id) → lab_orders(id, patient_id)` |
| Clinical rows belong to the encounter's patient | composite FKs to `encounters(id, patient_id)` |
| Result entered and validated by different people | `CHECK (validated_by IS NULL OR validated_by <> entered_by)` |
| One active consent per patient+scope | partial unique index `consents_one_active` |
| One active prescription per patient+medication | partial unique index `rx_one_active` |
| Audit is append-only | triggers raise on UPDATE/DELETE/TRUNCATE |
| An inbound FHIR resource is imported once | partial unique index `fhir_import_once` |
| Valid values for dose, duration, status, sex, scope … | `CHECK` constraints |

## Indexes (measured: `evidence/assessment-03-database/query-plans.txt`, 20k patients / 133k appointments)
`appt_provider_start_idx (provider_id, start_at)`, `appt_patient_start_idx (patient_id, start_at DESC)`, GiST exclusion indexes (also serve conflict probes), `patients_mrn_key`, trigram GIN indexes for contains-search, `lab_status_idx`, `audit_*` indexes, partial `jobs_ready_idx`.

## Migration strategy
Forward-only, numbered SQL files applied in order inside one transaction each, recorded in `schema_migrations`; CI applies them to an empty database twice (second run must be a no-op) and asserts the critical constraints exist. Before the first deployment `001` may still be edited; **after it, migrations are immutable** — change by adding a new file (additive first: add column → backfill → enforce). Reference data (roles/permissions) is synchronised from code on every migrate (`syncReferenceData`). Seed data (`npm run seed`) is synthetic and refuses to run in production.
