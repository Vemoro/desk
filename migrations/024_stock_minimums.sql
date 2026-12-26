CREATE TABLE stock_minimums (
  item_id uuid NOT NULL REFERENCES items(id),
  location_id uuid NOT NULL REFERENCES locations(id),
  minimum integer CHECK (minimum BETWEEN 1 AND 1000000),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY (item_id, location_id)
);
