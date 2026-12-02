CREATE TABLE haben_offer_transfers (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  origin text NOT NULL,
  snapshot jsonb NOT NULL,
  attempt_id uuid NOT NULL,
  state text NOT NULL CHECK (state IN ('pending', 'rejected', 'known')),
  offer_id uuid,
  CHECK ((state = 'known') = (offer_id IS NOT NULL))
);
