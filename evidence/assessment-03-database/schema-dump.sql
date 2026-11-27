--
-- PostgreSQL database dump
--

\restrict 5IloRbJSBDtp0kCm9xYxxI7MPWwcYRjsluL9i2Eu4rXqvhM5nuA6yEjIGh1hZjW

-- Dumped from database version 18.7
-- Dumped by pg_dump version 18.4

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'WIN1252';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: btree_gist; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;


--
-- Name: EXTENSION btree_gist; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';


--
-- Name: pgcrypto; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public;


--
-- Name: EXTENSION pgcrypto; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION pgcrypto IS 'cryptographic functions';


--
-- Name: audit_logs_immutable(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_logs_immutable() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: appointments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appointments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    start_at timestamp with time zone NOT NULL,
    end_at timestamp with time zone NOT NULL,
    status text DEFAULT 'scheduled'::text NOT NULL,
    reason text,
    cancel_reason text,
    checked_in_at timestamp with time zone,
    rescheduled_from uuid,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT appointments_check CHECK ((end_at > start_at)),
    CONSTRAINT appointments_status_check CHECK ((status = ANY (ARRAY['scheduled'::text, 'confirmed'::text, 'checked_in'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text, 'no_show'::text])))
);
ALTER TABLE ONLY public.appointments ALTER COLUMN id SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN patient_id SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN provider_id SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN start_at SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN end_at SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN status SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN reason SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN cancel_reason SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN checked_in_at SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN rescheduled_from SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN created_by SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN created_at SET (pg_attver=135283456);
ALTER TABLE ONLY public.appointments ALTER COLUMN updated_at SET (pg_attver=135283456);


--
-- Name: encounters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.encounters (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    appointment_id uuid,
    status text DEFAULT 'open'::text NOT NULL,
    chief_complaint text,
    started_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT encounters_check CHECK (((completed_at IS NULL) OR (status = 'completed'::text))),
    CONSTRAINT encounters_status_check CHECK ((status = ANY (ARRAY['open'::text, 'in_progress'::text, 'completed'::text, 'cancelled'::text])))
);
ALTER TABLE ONLY public.encounters ALTER COLUMN id SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN patient_id SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN provider_id SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN appointment_id SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN status SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN chief_complaint SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN started_at SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN completed_at SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN created_at SET (pg_attver=135465728);
ALTER TABLE ONLY public.encounters ALTER COLUMN updated_at SET (pg_attver=135465728);


--
-- Name: analytics_appointments; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.analytics_appointments AS
 SELECT id,
    provider_id,
    status,
    start_at,
    end_at,
    checked_in_at,
    created_at,
    ( SELECT e.started_at
           FROM public.encounters e
          WHERE (e.appointment_id = a.id)) AS encounter_started_at
   FROM public.appointments a;


--
-- Name: lab_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lab_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    encounter_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    ordered_by uuid NOT NULL,
    test_code text NOT NULL,
    test_name text NOT NULL,
    status text DEFAULT 'ordered'::text NOT NULL,
    ordered_at timestamp with time zone DEFAULT now() NOT NULL,
    collected_at timestamp with time zone,
    resulted_at timestamp with time zone,
    validated_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lab_orders_status_check CHECK ((status = ANY (ARRAY['ordered'::text, 'collected'::text, 'received'::text, 'in_analysis'::text, 'resulted'::text, 'validated'::text, 'rejected'::text, 'cancelled'::text])))
);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN id SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN encounter_id SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN patient_id SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN ordered_by SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN test_code SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN test_name SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN status SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN ordered_at SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN collected_at SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN resulted_at SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN validated_at SET (pg_attver=135717864);
ALTER TABLE ONLY public.lab_orders ALTER COLUMN updated_at SET (pg_attver=135717864);


--
-- Name: analytics_lab_orders; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.analytics_lab_orders AS
 SELECT id,
    test_code,
    status,
    ordered_at,
    collected_at,
    resulted_at,
    validated_at
   FROM public.lab_orders;


--
-- Name: patients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid,
    mrn text NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    date_of_birth date NOT NULL,
    sex text NOT NULL,
    phone text,
    email text,
    address text,
    medical_history text,
    status text DEFAULT 'active'::text NOT NULL,
    created_by uuid,
    deleted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT patients_date_of_birth_check CHECK ((date_of_birth <= CURRENT_DATE)),
    CONSTRAINT patients_sex_check CHECK ((sex = ANY (ARRAY['female'::text, 'male'::text, 'other'::text, 'unknown'::text]))),
    CONSTRAINT patients_status_check CHECK ((status = ANY (ARRAY['active'::text, 'inactive'::text, 'deceased'::text])))
);
ALTER TABLE ONLY public.patients ALTER COLUMN id SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN user_id SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN mrn SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN first_name SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN last_name SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN date_of_birth SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN sex SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN phone SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN email SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN address SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN medical_history SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN status SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN created_by SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN deleted_at SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN created_at SET (pg_attver=135174520);
ALTER TABLE ONLY public.patients ALTER COLUMN updated_at SET (pg_attver=135174520);


--
-- Name: analytics_patients; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.analytics_patients AS
 SELECT id,
    date_of_birth,
    sex,
    status
   FROM public.patients
  WHERE (deleted_at IS NULL);


--
-- Name: provider_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_id uuid NOT NULL,
    weekday smallint NOT NULL,
    start_time time without time zone NOT NULL,
    end_time time without time zone NOT NULL,
    CONSTRAINT provider_schedules_check CHECK ((end_time > start_time)),
    CONSTRAINT provider_schedules_weekday_check CHECK (((weekday >= 0) AND (weekday <= 6)))
);
ALTER TABLE ONLY public.provider_schedules ALTER COLUMN id SET (pg_attver=135122536);
ALTER TABLE ONLY public.provider_schedules ALTER COLUMN provider_id SET (pg_attver=135122536);
ALTER TABLE ONLY public.provider_schedules ALTER COLUMN weekday SET (pg_attver=135122536);
ALTER TABLE ONLY public.provider_schedules ALTER COLUMN start_time SET (pg_attver=135122536);
ALTER TABLE ONLY public.provider_schedules ALTER COLUMN end_time SET (pg_attver=135122536);


--
-- Name: providers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.providers (
    staff_id uuid NOT NULL,
    specialty text NOT NULL,
    timezone text DEFAULT 'UTC'::text NOT NULL,
    slot_minutes integer DEFAULT 30 NOT NULL,
    CONSTRAINT providers_slot_minutes_check CHECK (((slot_minutes >= 5) AND (slot_minutes <= 240)))
);
ALTER TABLE ONLY public.providers ALTER COLUMN staff_id SET (pg_attver=135098216);
ALTER TABLE ONLY public.providers ALTER COLUMN specialty SET (pg_attver=135098216);
ALTER TABLE ONLY public.providers ALTER COLUMN timezone SET (pg_attver=135098216);
ALTER TABLE ONLY public.providers ALTER COLUMN slot_minutes SET (pg_attver=135098216);


--
-- Name: analytics_provider_hours; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.analytics_provider_hours AS
 SELECT p.staff_id AS provider_id,
    p.timezone,
    s.weekday,
    s.start_time,
    s.end_time
   FROM (public.providers p
     JOIN public.provider_schedules s ON ((s.provider_id = p.staff_id)));


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id bigint NOT NULL,
    request_id text,
    actor_id uuid,
    actor_role text,
    action text NOT NULL,
    resource_type text,
    resource_id text,
    patient_id uuid,
    outcome text NOT NULL,
    ip text,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_logs_outcome_check CHECK ((outcome = ANY (ARRAY['success'::text, 'denied'::text, 'failure'::text])))
);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN request_id SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN actor_id SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN actor_role SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN action SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN resource_type SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN resource_id SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN patient_id SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN outcome SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN ip SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN meta SET (pg_attver=135997360);
ALTER TABLE ONLY public.audit_logs ALTER COLUMN created_at SET (pg_attver=135997360);


--
-- Name: audit_logs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_logs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_logs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_logs_id_seq OWNED BY public.audit_logs.id;


--
-- Name: consent_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.consent_history (
    id bigint NOT NULL,
    consent_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    action text NOT NULL,
    actor_id uuid NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT consent_history_action_check CHECK ((action = ANY (ARRAY['granted'::text, 'revoked'::text])))
);
ALTER TABLE ONLY public.consent_history ALTER COLUMN id SET (pg_attver=135958552);
ALTER TABLE ONLY public.consent_history ALTER COLUMN consent_id SET (pg_attver=135958552);
ALTER TABLE ONLY public.consent_history ALTER COLUMN patient_id SET (pg_attver=135958552);
ALTER TABLE ONLY public.consent_history ALTER COLUMN action SET (pg_attver=135958552);
ALTER TABLE ONLY public.consent_history ALTER COLUMN actor_id SET (pg_attver=135958552);
ALTER TABLE ONLY public.consent_history ALTER COLUMN at SET (pg_attver=135958552);


--
-- Name: consent_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.consent_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: consent_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.consent_history_id_seq OWNED BY public.consent_history.id;


--
-- Name: consents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.consents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid NOT NULL,
    scope text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    granted_at timestamp with time zone DEFAULT now() NOT NULL,
    revoked_at timestamp with time zone,
    recorded_by uuid NOT NULL,
    CONSTRAINT consents_check CHECK (((status = 'revoked'::text) = (revoked_at IS NOT NULL))),
    CONSTRAINT consents_scope_check CHECK ((scope = ANY (ARRAY['treatment'::text, 'lab'::text, 'billing'::text, 'fhir_share'::text]))),
    CONSTRAINT consents_status_check CHECK ((status = ANY (ARRAY['active'::text, 'revoked'::text])))
);
ALTER TABLE ONLY public.consents ALTER COLUMN id SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN patient_id SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN scope SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN status SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN granted_at SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN revoked_at SET (pg_attver=135909296);
ALTER TABLE ONLY public.consents ALTER COLUMN recorded_by SET (pg_attver=135909296);


--
-- Name: departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.departments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.departments ALTER COLUMN id SET (pg_attver=135022344);
ALTER TABLE ONLY public.departments ALTER COLUMN code SET (pg_attver=135022344);
ALTER TABLE ONLY public.departments ALTER COLUMN name SET (pg_attver=135022344);
ALTER TABLE ONLY public.departments ALTER COLUMN active SET (pg_attver=135022344);
ALTER TABLE ONLY public.departments ALTER COLUMN created_at SET (pg_attver=135022344);


--
-- Name: diagnoses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.diagnoses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    encounter_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    code text NOT NULL,
    description text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN id SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN encounter_id SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN patient_id SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN code SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN description SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN created_by SET (pg_attver=135625808);
ALTER TABLE ONLY public.diagnoses ALTER COLUMN created_at SET (pg_attver=135625808);


--
-- Name: encounter_notes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.encounter_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    encounter_id uuid NOT NULL,
    author_id uuid NOT NULL,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT encounter_notes_body_check CHECK (((length(body) >= 1) AND (length(body) <= 5000)))
);
ALTER TABLE ONLY public.encounter_notes ALTER COLUMN id SET (pg_attver=135527432);
ALTER TABLE ONLY public.encounter_notes ALTER COLUMN encounter_id SET (pg_attver=135527432);
ALTER TABLE ONLY public.encounter_notes ALTER COLUMN author_id SET (pg_attver=135527432);
ALTER TABLE ONLY public.encounter_notes ALTER COLUMN body SET (pg_attver=135527432);
ALTER TABLE ONLY public.encounter_notes ALTER COLUMN created_at SET (pg_attver=135527432);


--
-- Name: fhir_sync_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.fhir_sync_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    resource_type text NOT NULL,
    local_id uuid NOT NULL,
    remote_id text,
    direction text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT fhir_sync_records_direction_check CHECK ((direction = ANY (ARRAY['export'::text, 'import'::text]))),
    CONSTRAINT fhir_sync_records_resource_type_check CHECK ((resource_type = ANY (ARRAY['Patient'::text, 'Appointment'::text, 'Encounter'::text, 'Observation'::text]))),
    CONSTRAINT fhir_sync_records_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'synced'::text, 'failed'::text])))
);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN id SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN resource_type SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN local_id SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN remote_id SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN direction SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN status SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN attempts SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN last_error SET (pg_attver=136134640);
ALTER TABLE ONLY public.fhir_sync_records ALTER COLUMN updated_at SET (pg_attver=136134640);


--
-- Name: idempotency_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.idempotency_keys (
    key text NOT NULL,
    user_id uuid NOT NULL,
    route text NOT NULL,
    request_hash text NOT NULL,
    status_code integer,
    response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN key SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN user_id SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN route SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN request_hash SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN status_code SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN response SET (pg_attver=136168632);
ALTER TABLE ONLY public.idempotency_keys ALTER COLUMN created_at SET (pg_attver=136168632);


--
-- Name: invoice_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoice_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    invoice_id uuid NOT NULL,
    description text NOT NULL,
    quantity integer NOT NULL,
    unit_cents bigint NOT NULL,
    CONSTRAINT invoice_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT invoice_items_unit_cents_check CHECK ((unit_cents >= 0))
);
ALTER TABLE ONLY public.invoice_items ALTER COLUMN id SET (pg_attver=135882128);
ALTER TABLE ONLY public.invoice_items ALTER COLUMN invoice_id SET (pg_attver=135882128);
ALTER TABLE ONLY public.invoice_items ALTER COLUMN description SET (pg_attver=135882128);
ALTER TABLE ONLY public.invoice_items ALTER COLUMN quantity SET (pg_attver=135882128);
ALTER TABLE ONLY public.invoice_items ALTER COLUMN unit_cents SET (pg_attver=135882128);


--
-- Name: invoice_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.invoice_seq
    START WITH 1000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: invoices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invoices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    number text NOT NULL,
    patient_id uuid NOT NULL,
    encounter_id uuid,
    status text DEFAULT 'draft'::text NOT NULL,
    total_cents bigint DEFAULT 0 NOT NULL,
    currency character(3) DEFAULT 'USD'::bpchar NOT NULL,
    issued_at timestamp with time zone,
    paid_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT invoices_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'issued'::text, 'paid_simulated'::text, 'void'::text]))),
    CONSTRAINT invoices_total_cents_check CHECK ((total_cents >= 0))
);
ALTER TABLE ONLY public.invoices ALTER COLUMN id SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN number SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN patient_id SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN encounter_id SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN status SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN total_cents SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN currency SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN issued_at SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN paid_at SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN created_by SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN created_at SET (pg_attver=135827248);
ALTER TABLE ONLY public.invoices ALTER COLUMN updated_at SET (pg_attver=135827248);


--
-- Name: jobs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type text NOT NULL,
    idempotency_key text NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    max_attempts integer DEFAULT 5 NOT NULL,
    run_after timestamp with time zone DEFAULT now() NOT NULL,
    locked_at timestamp with time zone,
    last_error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text])))
);
ALTER TABLE ONLY public.jobs ALTER COLUMN id SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN type SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN idempotency_key SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN payload SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN status SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN attempts SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN max_attempts SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN run_after SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN locked_at SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN last_error SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN created_at SET (pg_attver=136048792);
ALTER TABLE ONLY public.jobs ALTER COLUMN updated_at SET (pg_attver=136048792);


--
-- Name: lab_results; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lab_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    lab_order_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    analyte text NOT NULL,
    value_num numeric NOT NULL,
    unit text NOT NULL,
    ref_low numeric,
    ref_high numeric,
    flag text DEFAULT 'normal'::text NOT NULL,
    entered_by uuid NOT NULL,
    validated_by uuid,
    validated_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lab_results_check CHECK (((validated_by IS NULL) OR (validated_by <> entered_by))),
    CONSTRAINT lab_results_check1 CHECK (((ref_low IS NULL) OR (ref_high IS NULL) OR (ref_low <= ref_high))),
    CONSTRAINT lab_results_flag_check CHECK ((flag = ANY (ARRAY['low'::text, 'normal'::text, 'high'::text])))
);
ALTER TABLE ONLY public.lab_results ALTER COLUMN id SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN lab_order_id SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN patient_id SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN analyte SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN value_num SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN unit SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN ref_low SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN ref_high SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN flag SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN entered_by SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN validated_by SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN validated_at SET (pg_attver=135769008);
ALTER TABLE ONLY public.lab_results ALTER COLUMN created_at SET (pg_attver=135769008);


--
-- Name: medication_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.medication_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    encounter_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    prescriber_id uuid NOT NULL,
    medication text NOT NULL,
    dose_value numeric NOT NULL,
    dose_unit text NOT NULL,
    frequency text NOT NULL,
    duration_days integer NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT medication_orders_dose_unit_check CHECK ((dose_unit = ANY (ARRAY['mg'::text, 'g'::text, 'mcg'::text, 'ml'::text, 'units'::text, 'tablet'::text]))),
    CONSTRAINT medication_orders_dose_value_check CHECK ((dose_value > (0)::numeric)),
    CONSTRAINT medication_orders_duration_days_check CHECK (((duration_days >= 1) AND (duration_days <= 365))),
    CONSTRAINT medication_orders_frequency_check CHECK ((frequency = ANY (ARRAY['once_daily'::text, 'twice_daily'::text, 'three_times_daily'::text, 'four_times_daily'::text, 'weekly'::text, 'as_needed'::text]))),
    CONSTRAINT medication_orders_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'completed'::text, 'cancelled'::text, 'discontinued'::text])))
);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN id SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN encounter_id SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN patient_id SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN prescriber_id SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN medication SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN dose_value SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN dose_unit SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN frequency SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN duration_days SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN status SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN created_at SET (pg_attver=135658752);
ALTER TABLE ONLY public.medication_orders ALTER COLUMN updated_at SET (pg_attver=135658752);


--
-- Name: mrn_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.mrn_seq
    START WITH 1000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid,
    type text NOT NULL,
    channel text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    idempotency_key text NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    CONSTRAINT notifications_channel_check CHECK ((channel = ANY (ARRAY['email'::text, 'sms'::text]))),
    CONSTRAINT notifications_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text]))),
    CONSTRAINT notifications_type_check CHECK ((type = ANY (ARRAY['appointment_confirmation'::text, 'appointment_cancellation'::text, 'appointment_reminder'::text, 'lab_result'::text, 'billing'::text])))
);
ALTER TABLE ONLY public.notifications ALTER COLUMN id SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN patient_id SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN type SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN channel SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN status SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN idempotency_key SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN attempts SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN last_error SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN payload SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN created_at SET (pg_attver=136093384);
ALTER TABLE ONLY public.notifications ALTER COLUMN sent_at SET (pg_attver=136093384);


--
-- Name: observations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.observations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    encounter_id uuid NOT NULL,
    patient_id uuid NOT NULL,
    code text NOT NULL,
    display text NOT NULL,
    value_num numeric NOT NULL,
    unit text NOT NULL,
    recorded_by uuid NOT NULL,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.observations ALTER COLUMN id SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN encounter_id SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN patient_id SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN code SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN display SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN value_num SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN unit SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN recorded_by SET (pg_attver=135574416);
ALTER TABLE ONLY public.observations ALTER COLUMN recorded_at SET (pg_attver=135574416);


--
-- Name: password_resets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.password_resets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.password_resets ALTER COLUMN id SET (pg_attver=134994616);
ALTER TABLE ONLY public.password_resets ALTER COLUMN user_id SET (pg_attver=134994616);
ALTER TABLE ONLY public.password_resets ALTER COLUMN token_hash SET (pg_attver=134994616);
ALTER TABLE ONLY public.password_resets ALTER COLUMN expires_at SET (pg_attver=134994616);
ALTER TABLE ONLY public.password_resets ALTER COLUMN used_at SET (pg_attver=134994616);
ALTER TABLE ONLY public.password_resets ALTER COLUMN created_at SET (pg_attver=134994616);


--
-- Name: patient_care_assignments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.patient_care_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid NOT NULL,
    staff_id uuid NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.patient_care_assignments ALTER COLUMN id SET (pg_attver=135235864);
ALTER TABLE ONLY public.patient_care_assignments ALTER COLUMN patient_id SET (pg_attver=135235864);
ALTER TABLE ONLY public.patient_care_assignments ALTER COLUMN staff_id SET (pg_attver=135235864);
ALTER TABLE ONLY public.patient_care_assignments ALTER COLUMN active SET (pg_attver=135235864);
ALTER TABLE ONLY public.patient_care_assignments ALTER COLUMN created_at SET (pg_attver=135235864);


--
-- Name: permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.permissions (
    code text NOT NULL
);
ALTER TABLE ONLY public.permissions ALTER COLUMN code SET (pg_attver=134757808);


--
-- Name: provider_time_off; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.provider_time_off (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider_id uuid NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    reason text,
    CONSTRAINT provider_time_off_check CHECK ((ends_at > starts_at))
);
ALTER TABLE ONLY public.provider_time_off ALTER COLUMN id SET (pg_attver=135150856);
ALTER TABLE ONLY public.provider_time_off ALTER COLUMN provider_id SET (pg_attver=135150856);
ALTER TABLE ONLY public.provider_time_off ALTER COLUMN starts_at SET (pg_attver=135150856);
ALTER TABLE ONLY public.provider_time_off ALTER COLUMN ends_at SET (pg_attver=135150856);
ALTER TABLE ONLY public.provider_time_off ALTER COLUMN reason SET (pg_attver=135150856);


--
-- Name: role_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_permissions (
    role_id smallint NOT NULL,
    permission_code text NOT NULL
);
ALTER TABLE ONLY public.role_permissions ALTER COLUMN role_id SET (pg_attver=134797872);
ALTER TABLE ONLY public.role_permissions ALTER COLUMN permission_code SET (pg_attver=134797872);


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id smallint NOT NULL,
    name text NOT NULL
);
ALTER TABLE ONLY public.roles ALTER COLUMN id SET (pg_attver=134702592);
ALTER TABLE ONLY public.roles ALTER COLUMN name SET (pg_attver=134702592);


--
-- Name: roles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.roles_id_seq
    AS smallint
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: roles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.roles_id_seq OWNED BY public.roles.id;


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    name text NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.schema_migrations ALTER COLUMN name SET (pg_attver=134384440);
ALTER TABLE ONLY public.schema_migrations ALTER COLUMN applied_at SET (pg_attver=134384440);


--
-- Name: sessions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    family_id uuid NOT NULL,
    token_hash text NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    revoked_at timestamp with time zone,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.sessions ALTER COLUMN id SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN user_id SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN family_id SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN token_hash SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN expires_at SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN revoked_at SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN user_agent SET (pg_attver=134932352);
ALTER TABLE ONLY public.sessions ALTER COLUMN created_at SET (pg_attver=134932352);


--
-- Name: staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    department_id uuid,
    first_name text NOT NULL,
    last_name text NOT NULL,
    staff_type text NOT NULL,
    license_no text,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT staff_staff_type_check CHECK ((staff_type = ANY (ARRAY['doctor'::text, 'nurse'::text, 'lab_technician'::text, 'billing_officer'::text, 'receptionist'::text, 'admin'::text])))
);
ALTER TABLE ONLY public.staff ALTER COLUMN id SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN user_id SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN department_id SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN first_name SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN last_name SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN staff_type SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN license_no SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN active SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN created_at SET (pg_attver=135047440);
ALTER TABLE ONLY public.staff ALTER COLUMN updated_at SET (pg_attver=135047440);


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL,
    role_id smallint NOT NULL
);
ALTER TABLE ONLY public.user_roles ALTER COLUMN user_id SET (pg_attver=134865672);
ALTER TABLE ONLY public.user_roles ALTER COLUMN role_id SET (pg_attver=134865672);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    failed_logins integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT users_status_check CHECK ((status = ANY (ARRAY['active'::text, 'disabled'::text, 'locked'::text])))
);
ALTER TABLE ONLY public.users ALTER COLUMN id SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN email SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN password_hash SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN status SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN failed_logins SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN locked_until SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN created_at SET (pg_attver=134821176);
ALTER TABLE ONLY public.users ALTER COLUMN updated_at SET (pg_attver=134821176);


--
-- Name: waiting_list; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.waiting_list (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    patient_id uuid NOT NULL,
    provider_id uuid NOT NULL,
    earliest_at timestamp with time zone NOT NULL,
    latest_at timestamp with time zone NOT NULL,
    status text DEFAULT 'waiting'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT waiting_list_check CHECK ((latest_at > earliest_at)),
    CONSTRAINT waiting_list_status_check CHECK ((status = ANY (ARRAY['waiting'::text, 'offered'::text, 'booked'::text, 'removed'::text])))
);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN id SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN patient_id SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN provider_id SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN earliest_at SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN latest_at SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN status SET (pg_attver=135428144);
ALTER TABLE ONLY public.waiting_list ALTER COLUMN created_at SET (pg_attver=135428144);


--
-- Name: audit_logs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs ALTER COLUMN id SET DEFAULT nextval('public.audit_logs_id_seq'::regclass);


--
-- Name: consent_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consent_history ALTER COLUMN id SET DEFAULT nextval('public.consent_history_id_seq'::regclass);


--
-- Name: roles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles ALTER COLUMN id SET DEFAULT nextval('public.roles_id_seq'::regclass);


--
-- Name: appointments appointments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_pkey PRIMARY KEY (id);


--
-- Name: appointments appt_no_patient_overlap; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appt_no_patient_overlap EXCLUDE USING gist (patient_id WITH =, tstzrange(start_at, end_at) WITH &&) WHERE ((status = ANY (ARRAY['scheduled'::text, 'confirmed'::text, 'checked_in'::text, 'in_progress'::text])));


--
-- Name: appointments appt_no_provider_overlap; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appt_no_provider_overlap EXCLUDE USING gist (provider_id WITH =, tstzrange(start_at, end_at) WITH &&) WHERE ((status = ANY (ARRAY['scheduled'::text, 'confirmed'::text, 'checked_in'::text, 'in_progress'::text])));


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: consent_history consent_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consent_history
    ADD CONSTRAINT consent_history_pkey PRIMARY KEY (id);


--
-- Name: consents consents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consents
    ADD CONSTRAINT consents_pkey PRIMARY KEY (id);


--
-- Name: departments departments_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_code_key UNIQUE (code);


--
-- Name: departments departments_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_name_key UNIQUE (name);


--
-- Name: departments departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);


--
-- Name: diagnoses diagnoses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diagnoses
    ADD CONSTRAINT diagnoses_pkey PRIMARY KEY (id);


--
-- Name: encounter_notes encounter_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounter_notes
    ADD CONSTRAINT encounter_notes_pkey PRIMARY KEY (id);


--
-- Name: encounters encounters_appointment_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_appointment_id_key UNIQUE (appointment_id);


--
-- Name: encounters encounters_id_patient_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_id_patient_id_key UNIQUE (id, patient_id);


--
-- Name: encounters encounters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_pkey PRIMARY KEY (id);


--
-- Name: fhir_sync_records fhir_sync_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fhir_sync_records
    ADD CONSTRAINT fhir_sync_records_pkey PRIMARY KEY (id);


--
-- Name: fhir_sync_records fhir_sync_records_resource_type_local_id_direction_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.fhir_sync_records
    ADD CONSTRAINT fhir_sync_records_resource_type_local_id_direction_key UNIQUE (resource_type, local_id, direction);


--
-- Name: idempotency_keys idempotency_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.idempotency_keys
    ADD CONSTRAINT idempotency_keys_pkey PRIMARY KEY (user_id, key);


--
-- Name: invoice_items invoice_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_pkey PRIMARY KEY (id);


--
-- Name: invoices invoices_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_number_key UNIQUE (number);


--
-- Name: invoices invoices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_pkey PRIMARY KEY (id);


--
-- Name: jobs jobs_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: jobs jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.jobs
    ADD CONSTRAINT jobs_pkey PRIMARY KEY (id);


--
-- Name: lab_orders lab_orders_id_patient_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_orders
    ADD CONSTRAINT lab_orders_id_patient_id_key UNIQUE (id, patient_id);


--
-- Name: lab_orders lab_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_orders
    ADD CONSTRAINT lab_orders_pkey PRIMARY KEY (id);


--
-- Name: lab_results lab_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_results
    ADD CONSTRAINT lab_results_pkey PRIMARY KEY (id);


--
-- Name: medication_orders medication_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_orders
    ADD CONSTRAINT medication_orders_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_idempotency_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_idempotency_key_key UNIQUE (idempotency_key);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: observations observations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.observations
    ADD CONSTRAINT observations_pkey PRIMARY KEY (id);


--
-- Name: password_resets password_resets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_pkey PRIMARY KEY (id);


--
-- Name: password_resets password_resets_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_token_hash_key UNIQUE (token_hash);


--
-- Name: patient_care_assignments patient_care_assignments_patient_id_staff_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_care_assignments
    ADD CONSTRAINT patient_care_assignments_patient_id_staff_id_key UNIQUE (patient_id, staff_id);


--
-- Name: patient_care_assignments patient_care_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_care_assignments
    ADD CONSTRAINT patient_care_assignments_pkey PRIMARY KEY (id);


--
-- Name: patients patients_mrn_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_mrn_key UNIQUE (mrn);


--
-- Name: patients patients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_pkey PRIMARY KEY (id);


--
-- Name: patients patients_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_user_id_key UNIQUE (user_id);


--
-- Name: permissions permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_pkey PRIMARY KEY (code);


--
-- Name: provider_schedules provider_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_schedules
    ADD CONSTRAINT provider_schedules_pkey PRIMARY KEY (id);


--
-- Name: provider_schedules provider_schedules_provider_id_weekday_start_time_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_schedules
    ADD CONSTRAINT provider_schedules_provider_id_weekday_start_time_key UNIQUE (provider_id, weekday, start_time);


--
-- Name: provider_time_off provider_time_off_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_time_off
    ADD CONSTRAINT provider_time_off_pkey PRIMARY KEY (id);


--
-- Name: providers providers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.providers
    ADD CONSTRAINT providers_pkey PRIMARY KEY (staff_id);


--
-- Name: role_permissions role_permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_pkey PRIMARY KEY (role_id, permission_code);


--
-- Name: roles roles_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_name_key UNIQUE (name);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (name);


--
-- Name: sessions sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_pkey PRIMARY KEY (id);


--
-- Name: sessions sessions_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_token_hash_key UNIQUE (token_hash);


--
-- Name: staff staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);


--
-- Name: staff staff_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_user_id_key UNIQUE (user_id);


--
-- Name: user_roles user_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_pkey PRIMARY KEY (user_id, role_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: waiting_list waiting_list_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.waiting_list
    ADD CONSTRAINT waiting_list_pkey PRIMARY KEY (id);


--
-- Name: appt_patient_start_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX appt_patient_start_idx ON public.appointments USING btree (patient_id, start_at DESC);


--
-- Name: appt_provider_start_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX appt_provider_start_idx ON public.appointments USING btree (provider_id, start_at);


--
-- Name: appt_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX appt_status_idx ON public.appointments USING btree (status, start_at);


--
-- Name: audit_action_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_action_idx ON public.audit_logs USING btree (action, created_at DESC);


--
-- Name: audit_actor_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_actor_idx ON public.audit_logs USING btree (actor_id, created_at DESC);


--
-- Name: audit_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX audit_patient_idx ON public.audit_logs USING btree (patient_id, created_at DESC);


--
-- Name: care_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX care_staff_idx ON public.patient_care_assignments USING btree (staff_id) WHERE active;


--
-- Name: consents_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX consents_one_active ON public.consents USING btree (patient_id, scope) WHERE (status = 'active'::text);


--
-- Name: dx_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX dx_patient_idx ON public.diagnoses USING btree (patient_id, created_at DESC);


--
-- Name: enc_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX enc_patient_idx ON public.encounters USING btree (patient_id, created_at DESC);


--
-- Name: enc_provider_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX enc_provider_idx ON public.encounters USING btree (provider_id, status);


--
-- Name: fhir_import_once; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX fhir_import_once ON public.fhir_sync_records USING btree (resource_type, remote_id) WHERE (direction = 'import'::text);


--
-- Name: inv_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX inv_patient_idx ON public.invoices USING btree (patient_id, created_at DESC);


--
-- Name: inv_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX inv_status_idx ON public.invoices USING btree (status);


--
-- Name: jobs_ready_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX jobs_ready_idx ON public.jobs USING btree (run_after) WHERE (status = 'queued'::text);


--
-- Name: lab_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lab_patient_idx ON public.lab_orders USING btree (patient_id, ordered_at DESC);


--
-- Name: lab_status_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX lab_status_idx ON public.lab_orders USING btree (status, ordered_at);


--
-- Name: labres_order_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX labres_order_idx ON public.lab_results USING btree (lab_order_id);


--
-- Name: notif_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX notif_patient_idx ON public.notifications USING btree (patient_id, created_at DESC);


--
-- Name: obs_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX obs_patient_idx ON public.observations USING btree (patient_id, recorded_at DESC);


--
-- Name: patients_name_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX patients_name_idx ON public.patients USING btree (lower(last_name), lower(first_name));


--
-- Name: rx_one_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX rx_one_active ON public.medication_orders USING btree (patient_id, lower(medication)) WHERE (status = 'active'::text);


--
-- Name: rx_patient_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX rx_patient_idx ON public.medication_orders USING btree (patient_id, created_at DESC);


--
-- Name: sessions_family_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sessions_family_idx ON public.sessions USING btree (family_id);


--
-- Name: sessions_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX sessions_user_idx ON public.sessions USING btree (user_id);


--
-- Name: staff_dept_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX staff_dept_idx ON public.staff USING btree (department_id);


--
-- Name: users_email_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX users_email_uq ON public.users USING btree (lower(email));


--
-- Name: waiting_unique_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX waiting_unique_active ON public.waiting_list USING btree (patient_id, provider_id) WHERE (status = 'waiting'::text);


--
-- Name: audit_logs audit_logs_no_truncate; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON public.audit_logs FOR EACH STATEMENT EXECUTE FUNCTION public.audit_logs_immutable();


--
-- Name: audit_logs audit_logs_no_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER audit_logs_no_update BEFORE DELETE OR UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.audit_logs_immutable();


--
-- Name: appointments appointments_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: appointments appointments_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: appointments appointments_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(staff_id);


--
-- Name: appointments appointments_rescheduled_from_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appointments
    ADD CONSTRAINT appointments_rescheduled_from_fkey FOREIGN KEY (rescheduled_from) REFERENCES public.appointments(id);


--
-- Name: consent_history consent_history_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consent_history
    ADD CONSTRAINT consent_history_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id);


--
-- Name: consent_history consent_history_consent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consent_history
    ADD CONSTRAINT consent_history_consent_id_fkey FOREIGN KEY (consent_id) REFERENCES public.consents(id);


--
-- Name: consent_history consent_history_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consent_history
    ADD CONSTRAINT consent_history_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: consents consents_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consents
    ADD CONSTRAINT consents_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: consents consents_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.consents
    ADD CONSTRAINT consents_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.users(id);


--
-- Name: diagnoses diagnoses_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diagnoses
    ADD CONSTRAINT diagnoses_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: diagnoses diagnoses_encounter_id_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.diagnoses
    ADD CONSTRAINT diagnoses_encounter_id_patient_id_fkey FOREIGN KEY (encounter_id, patient_id) REFERENCES public.encounters(id, patient_id);


--
-- Name: encounter_notes encounter_notes_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounter_notes
    ADD CONSTRAINT encounter_notes_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id);


--
-- Name: encounter_notes encounter_notes_encounter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounter_notes
    ADD CONSTRAINT encounter_notes_encounter_id_fkey FOREIGN KEY (encounter_id) REFERENCES public.encounters(id);


--
-- Name: encounters encounters_appointment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_appointment_id_fkey FOREIGN KEY (appointment_id) REFERENCES public.appointments(id);


--
-- Name: encounters encounters_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: encounters encounters_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.encounters
    ADD CONSTRAINT encounters_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(staff_id);


--
-- Name: invoice_items invoice_items_invoice_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoice_items
    ADD CONSTRAINT invoice_items_invoice_id_fkey FOREIGN KEY (invoice_id) REFERENCES public.invoices(id) ON DELETE CASCADE;


--
-- Name: invoices invoices_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: invoices invoices_encounter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_encounter_id_fkey FOREIGN KEY (encounter_id) REFERENCES public.encounters(id);


--
-- Name: invoices invoices_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invoices
    ADD CONSTRAINT invoices_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: lab_orders lab_orders_encounter_id_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_orders
    ADD CONSTRAINT lab_orders_encounter_id_patient_id_fkey FOREIGN KEY (encounter_id, patient_id) REFERENCES public.encounters(id, patient_id);


--
-- Name: lab_orders lab_orders_ordered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_orders
    ADD CONSTRAINT lab_orders_ordered_by_fkey FOREIGN KEY (ordered_by) REFERENCES public.providers(staff_id);


--
-- Name: lab_results lab_results_entered_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_results
    ADD CONSTRAINT lab_results_entered_by_fkey FOREIGN KEY (entered_by) REFERENCES public.users(id);


--
-- Name: lab_results lab_results_lab_order_id_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_results
    ADD CONSTRAINT lab_results_lab_order_id_patient_id_fkey FOREIGN KEY (lab_order_id, patient_id) REFERENCES public.lab_orders(id, patient_id);


--
-- Name: lab_results lab_results_validated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lab_results
    ADD CONSTRAINT lab_results_validated_by_fkey FOREIGN KEY (validated_by) REFERENCES public.users(id);


--
-- Name: medication_orders medication_orders_encounter_id_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_orders
    ADD CONSTRAINT medication_orders_encounter_id_patient_id_fkey FOREIGN KEY (encounter_id, patient_id) REFERENCES public.encounters(id, patient_id);


--
-- Name: medication_orders medication_orders_prescriber_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.medication_orders
    ADD CONSTRAINT medication_orders_prescriber_id_fkey FOREIGN KEY (prescriber_id) REFERENCES public.providers(staff_id);


--
-- Name: notifications notifications_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: observations observations_encounter_id_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.observations
    ADD CONSTRAINT observations_encounter_id_patient_id_fkey FOREIGN KEY (encounter_id, patient_id) REFERENCES public.encounters(id, patient_id);


--
-- Name: observations observations_recorded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.observations
    ADD CONSTRAINT observations_recorded_by_fkey FOREIGN KEY (recorded_by) REFERENCES public.users(id);


--
-- Name: password_resets password_resets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.password_resets
    ADD CONSTRAINT password_resets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: patient_care_assignments patient_care_assignments_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_care_assignments
    ADD CONSTRAINT patient_care_assignments_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: patient_care_assignments patient_care_assignments_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patient_care_assignments
    ADD CONSTRAINT patient_care_assignments_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(id);


--
-- Name: patients patients_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id);


--
-- Name: patients patients_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.patients
    ADD CONSTRAINT patients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: provider_schedules provider_schedules_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_schedules
    ADD CONSTRAINT provider_schedules_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(staff_id) ON DELETE CASCADE;


--
-- Name: provider_time_off provider_time_off_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.provider_time_off
    ADD CONSTRAINT provider_time_off_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(staff_id) ON DELETE CASCADE;


--
-- Name: providers providers_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.providers
    ADD CONSTRAINT providers_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(id);


--
-- Name: role_permissions role_permissions_permission_code_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_permission_code_fkey FOREIGN KEY (permission_code) REFERENCES public.permissions(code) ON DELETE CASCADE;


--
-- Name: role_permissions role_permissions_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: sessions sessions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sessions
    ADD CONSTRAINT sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: staff staff_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id);


--
-- Name: staff staff_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id);


--
-- Name: user_roles user_roles_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id);


--
-- Name: user_roles user_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT user_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: waiting_list waiting_list_patient_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.waiting_list
    ADD CONSTRAINT waiting_list_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id);


--
-- Name: waiting_list waiting_list_provider_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.waiting_list
    ADD CONSTRAINT waiting_list_provider_id_fkey FOREIGN KEY (provider_id) REFERENCES public.providers(staff_id);


--
-- PostgreSQL database dump complete
--

\unrestrict 5IloRbJSBDtp0kCm9xYxxI7MPWwcYRjsluL9i2Eu4rXqvhM5nuA6yEjIGh1hZjW

