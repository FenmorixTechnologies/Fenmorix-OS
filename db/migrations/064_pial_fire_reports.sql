-- FireWorks fire reports (PIAL 1710 report, Alarm Response list): the incident type and CAD event type decide which calls
-- count for 561 deployment and which are working fires; the CAD number links a report to the call in Active calls / Comms Statistics.
ALTER TABLE pial_fires ADD COLUMN IF NOT EXISTS incident_type text NOT NULL DEFAULT '';
ALTER TABLE pial_fires ADD COLUMN IF NOT EXISTS event_type text NOT NULL DEFAULT '';
ALTER TABLE pial_fires ADD COLUMN IF NOT EXISTS cad_number text NOT NULL DEFAULT '';

-- FireWorks lists a multi-day class (Fire Officer III, 40 hrs) as one line
ALTER TABLE pial_training DROP CONSTRAINT IF EXISTS pial_training_hours_check;
ALTER TABLE pial_training ADD CONSTRAINT pial_training_hours_check CHECK (hours >= 0 AND hours <= 400);
