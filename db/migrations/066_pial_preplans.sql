-- PIAL 580-H: FireWorks' PIAL Pre-Plan History, one row per building with its most recent pre-plan dates (comma-separated YYYY-MM-DD).
CREATE TABLE IF NOT EXISTS pial_preplans (
  property text PRIMARY KEY,
  description text NOT NULL DEFAULT '',
  district text NOT NULL DEFAULT '',
  dates text NOT NULL DEFAULT '',
  import_id integer
);
