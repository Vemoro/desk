CREATE TABLE stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid NOT NULL REFERENCES items(id),
  location_id uuid NOT NULL REFERENCES locations(id),
  actor_id uuid NOT NULL REFERENCES users(id),
  physical integer NOT NULL CHECK (physical >= 0),
  counted integer NOT NULL CHECK (counted >= 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 5000),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);

CREATE INDEX stock_counts_pair_history_idx ON stock_counts (item_id, location_id, created_at DESC, id);

ALTER TABLE movements
  DROP CONSTRAINT movements_action_check,
  ADD COLUMN stock_count_id uuid REFERENCES stock_counts(id),
  ADD CONSTRAINT movements_action_check CHECK (
    action IN ('receive','issue','return','consume','correct_receive','correct_consume',
      'transfer_in','transfer_out','count_increase','count_decrease')
  ),
  ADD CONSTRAINT movements_stock_count_check CHECK (
    (action IN ('count_increase','count_decrease') AND stock_count_id IS NOT NULL
      AND project_id IS NULL AND reservation_id IS NULL AND delivery_reference IS NULL)
    OR (action NOT IN ('count_increase','count_decrease') AND stock_count_id IS NULL)
  );

CREATE UNIQUE INDEX movements_stock_count_idx ON movements (stock_count_id) WHERE stock_count_id IS NOT NULL;
