ALTER TABLE costs
  ADD COLUMN auto_assignment_blocked boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT costs_blocked_assignment_is_empty
    CHECK (NOT auto_assignment_blocked OR project_id IS NULL);
