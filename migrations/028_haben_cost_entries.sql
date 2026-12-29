CREATE TABLE haben_cost_entries (
  cost_id uuid PRIMARY KEY REFERENCES costs(id) ON DELETE CASCADE,
  origin text NOT NULL,
  line_id uuid NOT NULL,
  entry_id uuid NOT NULL,
  reverses_entry_id uuid,
  dimension text NOT NULL CHECK (dimension IN ('kost1', 'kost2')),
  booked_line jsonb NOT NULL,
  UNIQUE (origin, line_id)
);

CREATE INDEX haben_cost_entries_booking_idx ON haben_cost_entries (origin, entry_id);
CREATE INDEX haben_cost_entries_reversal_idx ON haben_cost_entries (origin, reverses_entry_id)
  WHERE reverses_entry_id IS NOT NULL;
