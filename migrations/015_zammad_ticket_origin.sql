ALTER TABLE projects
  ADD COLUMN zammad_ticket_origin text,
  ADD COLUMN zammad_ticket_revision uuid;

UPDATE projects
SET zammad_ticket_revision = gen_random_uuid()
WHERE zammad_ticket_id IS NOT NULL;

ALTER TABLE projects
  DROP CONSTRAINT projects_zammad_ticket_id_key,
  ADD CONSTRAINT projects_zammad_ticket_revision_matches_link CHECK (
    (zammad_ticket_id IS NOT NULL AND zammad_ticket_revision IS NOT NULL)
    OR (zammad_ticket_id IS NULL AND zammad_ticket_revision IS NULL AND zammad_ticket_origin IS NULL)
  );

CREATE UNIQUE INDEX projects_zammad_confirmed_ticket_idx
  ON projects (zammad_ticket_origin, zammad_ticket_id) WHERE zammad_ticket_origin IS NOT NULL;
CREATE UNIQUE INDEX projects_zammad_legacy_ticket_idx
  ON projects (zammad_ticket_id) WHERE zammad_ticket_id IS NOT NULL AND zammad_ticket_origin IS NULL;
