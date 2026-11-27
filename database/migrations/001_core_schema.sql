-- MediCore core schema. Synthetic data only. All timestamps are timestamptz (UTC).
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SEQUENCE mrn_seq START 1000;

-- ===== Identity & access =====
CREATE TABLE roles (id smallserial PRIMARY KEY, name text NOT NULL UNIQUE);
CREATE TABLE permissions (code text PRIMARY KEY);
CREATE TABLE role_permissions (
  role_id smallint NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_code text NOT NULL REFERENCES permissions(code) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_code));

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled','locked')),
  failed_logins int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));

CREATE TABLE user_roles (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id smallint NOT NULL REFERENCES roles(id),
  PRIMARY KEY (user_id, role_id));

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_family_idx ON sessions (family_id);

CREATE TABLE password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());

-- ===== Organisation =====
CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  department_id uuid REFERENCES departments(id),
  first_name text NOT NULL,
  last_name text NOT NULL,
  staff_type text NOT NULL CHECK (staff_type IN ('doctor','nurse','lab_technician','billing_officer','receptionist','admin')),
  license_no text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX staff_dept_idx ON staff (department_id);

CREATE TABLE providers (
  staff_id uuid PRIMARY KEY REFERENCES staff(id),
  specialty text NOT NULL,
  timezone text NOT NULL DEFAULT 'UTC',
  slot_minutes int NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240));

CREATE TABLE provider_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(staff_id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  CHECK (end_time > start_time),
  UNIQUE (provider_id, weekday, start_time));

CREATE TABLE provider_time_off (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id uuid NOT NULL REFERENCES providers(staff_id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text,
  CHECK (ends_at > starts_at));

-- ===== Patients =====
CREATE TABLE patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id),
  mrn text NOT NULL UNIQUE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  date_of_birth date NOT NULL CHECK (date_of_birth <= CURRENT_DATE),
  sex text NOT NULL CHECK (sex IN ('female','male','other','unknown')),
  phone text,
  email text,
  address text,
  medical_history text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','deceased')),
  created_by uuid REFERENCES users(id),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX patients_name_idx ON patients (lower(last_name), lower(first_name));
-- the search endpoint uses contains-matching (LIKE '%term%'), which only trigram indexes can serve
CREATE INDEX patients_last_trgm ON patients USING gin (lower(last_name) gin_trgm_ops);
CREATE INDEX patients_first_trgm ON patients USING gin (lower(first_name) gin_trgm_ops);
CREATE INDEX patients_mrn_trgm ON patients USING gin (lower(mrn) gin_trgm_ops);

-- "Record relationship": which staff member is treating which patient
CREATE TABLE patient_care_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  staff_id uuid NOT NULL REFERENCES staff(id),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, staff_id));
CREATE INDEX care_staff_idx ON patient_care_assignments (staff_id) WHERE active;

-- ===== Scheduling =====
CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  provider_id uuid NOT NULL REFERENCES providers(staff_id),
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','confirmed','checked_in','in_progress','completed','cancelled','no_show')),
  reason text,
  cancel_reason text,
  checked_in_at timestamptz,
  rescheduled_from uuid REFERENCES appointments(id),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at),
  -- A provider cannot hold two live appointments that overlap (race-proof, enforced by the DB)
  CONSTRAINT appt_no_provider_overlap EXCLUDE USING gist
    (provider_id WITH =, tstzrange(start_at, end_at) WITH &&)
    WHERE (status IN ('scheduled','confirmed','checked_in','in_progress')),
  -- A patient cannot be in two places at once
  CONSTRAINT appt_no_patient_overlap EXCLUDE USING gist
    (patient_id WITH =, tstzrange(start_at, end_at) WITH &&)
    WHERE (status IN ('scheduled','confirmed','checked_in','in_progress')));
CREATE INDEX appt_provider_start_idx ON appointments (provider_id, start_at);
CREATE INDEX appt_patient_start_idx ON appointments (patient_id, start_at DESC);
CREATE INDEX appt_status_idx ON appointments (status, start_at);

CREATE TABLE waiting_list (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  provider_id uuid NOT NULL REFERENCES providers(staff_id),
  earliest_at timestamptz NOT NULL,
  latest_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (latest_at > earliest_at));
CREATE UNIQUE INDEX waiting_unique_active ON waiting_list (patient_id, provider_id) WHERE status = 'waiting';

-- ===== Clinical =====
CREATE TABLE encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  provider_id uuid NOT NULL REFERENCES providers(staff_id),
  appointment_id uuid UNIQUE REFERENCES appointments(id),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','completed','cancelled')),
  chief_complaint text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, patient_id),
  CHECK (completed_at IS NULL OR status = 'completed'));
CREATE INDEX enc_patient_idx ON encounters (patient_id, created_at DESC);
CREATE INDEX enc_provider_idx ON encounters (provider_id, status);

CREATE TABLE encounter_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES encounters(id),
  author_id uuid NOT NULL REFERENCES users(id),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE observations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  code text NOT NULL,
  display text NOT NULL,
  value_num numeric NOT NULL,
  unit text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id));
CREATE INDEX obs_patient_idx ON observations (patient_id, recorded_at DESC);

CREATE TABLE diagnoses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  code text NOT NULL,
  description text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id));
CREATE INDEX dx_patient_idx ON diagnoses (patient_id, created_at DESC);

CREATE TABLE medication_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  prescriber_id uuid NOT NULL REFERENCES providers(staff_id),
  medication text NOT NULL,
  dose_value numeric NOT NULL CHECK (dose_value > 0),
  dose_unit text NOT NULL CHECK (dose_unit IN ('mg','g','mcg','ml','units','tablet')),
  frequency text NOT NULL CHECK (frequency IN ('once_daily','twice_daily','three_times_daily','four_times_daily','weekly','as_needed')),
  duration_days int NOT NULL CHECK (duration_days BETWEEN 1 AND 365),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','cancelled','discontinued')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id));
CREATE INDEX rx_patient_idx ON medication_orders (patient_id, created_at DESC);

CREATE TABLE lab_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  ordered_by uuid NOT NULL REFERENCES providers(staff_id),
  test_code text NOT NULL,
  test_name text NOT NULL,
  status text NOT NULL DEFAULT 'ordered'
    CHECK (status IN ('ordered','collected','received','in_analysis','resulted','validated','rejected','cancelled')),
  ordered_at timestamptz NOT NULL DEFAULT now(),
  collected_at timestamptz,
  resulted_at timestamptz,
  validated_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, patient_id),
  FOREIGN KEY (encounter_id, patient_id) REFERENCES encounters(id, patient_id));
CREATE INDEX lab_status_idx ON lab_orders (status, ordered_at);
CREATE INDEX lab_patient_idx ON lab_orders (patient_id, ordered_at DESC);

-- patient_id is repeated on purpose: the composite FK makes a result for the wrong patient impossible.
CREATE TABLE lab_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lab_order_id uuid NOT NULL,
  patient_id uuid NOT NULL,
  analyte text NOT NULL,
  value_num numeric NOT NULL,
  unit text NOT NULL,
  ref_low numeric,
  ref_high numeric,
  flag text NOT NULL DEFAULT 'normal' CHECK (flag IN ('low','normal','high')),
  entered_by uuid NOT NULL REFERENCES users(id),
  validated_by uuid REFERENCES users(id),
  validated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (lab_order_id, patient_id) REFERENCES lab_orders(id, patient_id),
  CHECK (validated_by IS NULL OR validated_by <> entered_by),
  CHECK (ref_low IS NULL OR ref_high IS NULL OR ref_low <= ref_high));
CREATE INDEX labres_order_idx ON lab_results (lab_order_id);

-- ===== Billing (payments are SIMULATED only) =====
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES patients(id),
  encounter_id uuid REFERENCES encounters(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid_simulated','void')),
  total_cents bigint NOT NULL DEFAULT 0 CHECK (total_cents >= 0),
  currency char(3) NOT NULL DEFAULT 'USD',
  issued_at timestamptz,
  paid_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX inv_patient_idx ON invoices (patient_id, created_at DESC);
CREATE INDEX inv_status_idx ON invoices (status);

CREATE TABLE invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description text NOT NULL,
  quantity int NOT NULL CHECK (quantity > 0),
  unit_cents bigint NOT NULL CHECK (unit_cents >= 0));

-- ===== Consent =====
CREATE TABLE consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  scope text NOT NULL CHECK (scope IN ('treatment','lab','billing','fhir_share')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  recorded_by uuid NOT NULL REFERENCES users(id),
  CHECK ((status = 'revoked') = (revoked_at IS NOT NULL)));
CREATE UNIQUE INDEX consents_one_active ON consents (patient_id, scope) WHERE status = 'active';

CREATE TABLE consent_history (
  id bigserial PRIMARY KEY,
  consent_id uuid NOT NULL REFERENCES consents(id),
  patient_id uuid NOT NULL REFERENCES patients(id),
  action text NOT NULL CHECK (action IN ('granted','revoked')),
  actor_id uuid NOT NULL REFERENCES users(id),
  at timestamptz NOT NULL DEFAULT now());

-- ===== Audit (append-only) =====
CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  request_id text,
  actor_id uuid,
  actor_role text,
  action text NOT NULL,
  resource_type text,
  resource_id text,
  patient_id uuid,
  outcome text NOT NULL CHECK (outcome IN ('success','denied','failure')),
  ip text,
  meta jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_actor_idx ON audit_logs (actor_id, created_at DESC);
CREATE INDEX audit_patient_idx ON audit_logs (patient_id, created_at DESC);
CREATE INDEX audit_action_idx ON audit_logs (action, created_at DESC);
CREATE FUNCTION audit_logs_immutable() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_immutable();

-- ===== Async: generic job queue (retry-safe, SKIP LOCKED) + notifications =====
CREATE TABLE jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5,
  run_after timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX jobs_ready_idx ON jobs (run_after) WHERE status = 'queued';

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid REFERENCES patients(id),
  type text NOT NULL CHECK (type IN ('appointment_confirmation','appointment_cancellation','appointment_reminder','lab_result','billing')),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','failed')),
  idempotency_key text NOT NULL UNIQUE,
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz);
CREATE INDEX notif_patient_idx ON notifications (patient_id, created_at DESC);

CREATE TABLE fhir_sync_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_type text NOT NULL CHECK (resource_type IN ('Patient','Appointment','Encounter','Observation')),
  local_id uuid NOT NULL,
  remote_id text,
  direction text NOT NULL CHECK (direction IN ('export','import')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (resource_type, local_id, direction));

CREATE TABLE idempotency_keys (
  key text NOT NULL,
  user_id uuid NOT NULL,
  route text NOT NULL,
  request_hash text NOT NULL,
  status_code int,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key));

CREATE SEQUENCE invoice_seq START 1000;
-- Invalid prescription guard: one active order per patient+medication
CREATE UNIQUE INDEX rx_one_active ON medication_orders (patient_id, lower(medication)) WHERE status = 'active';
-- An inbound FHIR resource can only be imported once (idempotent import)
CREATE UNIQUE INDEX fhir_import_once ON fhir_sync_records (resource_type, remote_id) WHERE direction = 'import';
