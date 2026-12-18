-- Mock interview sessions. The stage deadlines are absolute times set by the
-- browser's clock (`clock`), so closing the tab does not pause them.
-- Additive only: a new table, which a process still on 0004 never reads.
CREATE TABLE interview_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id TEXT NOT NULL,
  challenge_version INTEGER NOT NULL,
  follow_up TEXT NOT NULL,          -- FollowUp JSON, fixed when the problem is drawn
  status TEXT NOT NULL CHECK (status IN ('active', 'finished', 'abandoned')),
  clock TEXT NOT NULL,              -- InterviewClock JSON: stage, deadline, time spent
  estimates TEXT NOT NULL,          -- {peak: number | null}
  design TEXT,                      -- DesignV2 JSON of the design stage, validated by designSchema
  deep_design TEXT,                 -- DesignV2 JSON of the deep dive, validated by designSchema
  result TEXT,                      -- InterviewResult JSON, set when the interview ends
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
