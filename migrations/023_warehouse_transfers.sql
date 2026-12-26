ALTER TABLE movements
  DROP CONSTRAINT movements_action_check,
  DROP CONSTRAINT movements_correction_check,
  ADD COLUMN transfer_id uuid,
  ADD CONSTRAINT movements_action_check CHECK (
    action IN ('receive','issue','return','consume','correct_receive','correct_consume','transfer_in','transfer_out')
  ),
  ADD CONSTRAINT movements_correction_check CHECK (
    (action IN ('correct_receive','correct_consume')
      AND corrects_movement_id IS NOT NULL AND corrects_movement_id <> id
      AND correction_reason IS NOT NULL AND length(btrim(correction_reason)) BETWEEN 1 AND 5000)
    OR
    (action NOT IN ('correct_receive','correct_consume')
      AND corrects_movement_id IS NULL AND correction_reason IS NULL)
  ),
  ADD CONSTRAINT movements_transfer_check CHECK (
    (action IN ('transfer_in','transfer_out')
      AND transfer_id IS NOT NULL AND project_id IS NULL AND reservation_id IS NULL AND delivery_reference IS NULL)
    OR (action NOT IN ('transfer_in','transfer_out') AND transfer_id IS NULL)
  );

CREATE UNIQUE INDEX movements_transfer_idx ON movements (transfer_id,action) WHERE transfer_id IS NOT NULL;
