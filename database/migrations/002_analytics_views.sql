-- De-identified, read-only views for the analytics service (no names, contact data or clinical text).
CREATE VIEW analytics_appointments AS
  SELECT a.id, a.provider_id, a.status, a.start_at, a.end_at, a.checked_in_at, a.created_at,
         (SELECT e.started_at FROM encounters e WHERE e.appointment_id = a.id) AS encounter_started_at
  FROM appointments a;
CREATE VIEW analytics_lab_orders AS
  SELECT id, test_code, status, ordered_at, collected_at, resulted_at, validated_at FROM lab_orders;
CREATE VIEW analytics_patients AS
  SELECT id, date_of_birth, sex, status FROM patients WHERE deleted_at IS NULL;
CREATE VIEW analytics_provider_hours AS
  SELECT p.staff_id AS provider_id, p.timezone, s.weekday, s.start_time, s.end_time FROM providers p JOIN provider_schedules s ON s.provider_id = p.staff_id;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'medicore_ro') THEN
    GRANT SELECT ON analytics_appointments, analytics_lab_orders, analytics_patients, analytics_provider_hours TO medicore_ro;
  END IF;
END $$;
