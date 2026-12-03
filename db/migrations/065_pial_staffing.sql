-- PIAL 571 personnel: on-duty strength per day (FireWorks "Annual Staffing Breakdown for ISO PIAL") and scheduled events attended by
-- off-duty / volunteer members (FireWorks "PIAL Additional Staffing"; 2021 Addendum 570A: event hours ÷ 8,760 added to the daily average).
CREATE TABLE IF NOT EXISTS pial_staffing (
  day date PRIMARY KEY,
  on_duty numeric(7,2) NOT NULL CHECK (on_duty >= 0 AND on_duty <= 1000),
  import_id integer
);
CREATE TABLE IF NOT EXISTS pial_events (
  id serial PRIMARY KEY,
  event_date date NOT NULL,
  title text NOT NULL DEFAULT '',
  length_h numeric(9,2),
  people numeric(7,2),
  total_h numeric(10,2) NOT NULL DEFAULT 0,
  counted boolean NOT NULL DEFAULT true,
  note text NOT NULL DEFAULT '',
  import_id integer
);
CREATE INDEX IF NOT EXISTS pial_events_date ON pial_events (event_date);
