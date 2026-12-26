CREATE TABLE kanban_checklist_requests (
  actor_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  request_data jsonb NOT NULL,
  response_data jsonb,
  PRIMARY KEY (actor_id, request_key)
);
