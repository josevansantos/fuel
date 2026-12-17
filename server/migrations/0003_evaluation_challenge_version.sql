-- The challenge version an evaluation ran against, so a pass recorded before
-- a challenge changed reads as a pass of an older version. Additive only: a
-- process still on 0002 keeps inserting with challenge_version NULL, which
-- reads as an older version.
ALTER TABLE evaluations ADD COLUMN challenge_version INTEGER;
