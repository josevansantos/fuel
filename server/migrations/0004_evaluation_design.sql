-- The design each evaluation ran, so the history can restore it or compare
-- it with the current one. Additive only: a process still on 0003 keeps
-- inserting with design NULL, which the history shows as not restorable.
ALTER TABLE evaluations ADD COLUMN design TEXT;
