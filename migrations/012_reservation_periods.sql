ALTER TABLE reservations ADD COLUMN period_revision uuid NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE reservation_period_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  reservation_id uuid REFERENCES reservations(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  previous_starts_at timestamptz NOT NULL,
  previous_ends_at timestamptz NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (previous_starts_at < previous_ends_at AND starts_at < ends_at)
);

CREATE INDEX reservation_period_history_project_time
  ON reservation_period_history(project_id, created_at DESC, id);
