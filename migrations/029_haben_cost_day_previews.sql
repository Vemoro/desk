CREATE TABLE haben_cost_day_previews (
  session_id uuid PRIMARY KEY REFERENCES auth_sessions(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE,
  day date NOT NULL,
  origin text NOT NULL,
  dimension text NOT NULL CHECK (dimension IN ('kost1', 'kost2')),
  phase text NOT NULL CHECK (phase IN ('prepare', 'ready', 'verify', 'done')),
  cursor text,
  lines jsonb NOT NULL DEFAULT '[]',
  revision text,
  blocked_reason text,
  imported integer,
  expires_at timestamptz NOT NULL
);

CREATE INDEX haben_cost_day_previews_expiry_idx ON haben_cost_day_previews(expires_at);
