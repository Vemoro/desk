CREATE TABLE calculation_line_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  line_id uuid NOT NULL,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  action text NOT NULL,
  previous_state jsonb,
  current_state jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    (action IN ('created','copied') AND previous_state IS NULL AND current_state IS NOT NULL)
    OR (action = 'updated' AND previous_state IS NOT NULL AND current_state IS NOT NULL AND previous_state <> current_state)
    OR (action = 'deleted' AND previous_state IS NOT NULL AND current_state IS NULL)
  )
);

CREATE INDEX calculation_line_history_project_time ON calculation_line_history(project_id, created_at DESC, id);
