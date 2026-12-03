-- Before 2026.12.03.6 the Training import read FireWorks' "Personnel Incident and Training Records" without its RecordType column,
-- so incident runs (and apparatus lines) went in as training hours and the class titles were left out. Take back what those imports
-- added (drill records that a removed row had superseded count again) so the report can be imported again the right way.
UPDATE training_records d SET superseded_by = NULL
  WHERE d.superseded_by IN (SELECT r.id FROM training_records r JOIN training_imports i ON i.id = r.import_id
                            WHERE i.file_name ~* 'personnel[^a-z]*incident');
DELETE FROM training_records r USING training_imports i
  WHERE i.id = r.import_id AND i.file_name ~* 'personnel[^a-z]*incident';
UPDATE training_imports SET rows_added = 0, file_name = file_name || ' (taken back: it also held incident runs; import it again)'
  WHERE file_name ~* 'personnel[^a-z]*incident' AND file_name NOT LIKE '%(taken back:%';
