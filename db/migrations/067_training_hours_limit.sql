-- FireWorks lists a multi-day class (Fire Officer, academy blocks) as one line: same 400-hour limit as the PIAL training import (064)
ALTER TABLE training_records DROP CONSTRAINT IF EXISTS training_records_hours_check;
ALTER TABLE training_records ADD CONSTRAINT training_records_hours_check CHECK (hours >= 0 AND hours <= 400);
