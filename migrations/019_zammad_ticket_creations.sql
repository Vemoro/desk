CREATE TABLE zammad_ticket_creations (
  project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE,
  origin text NOT NULL
);
