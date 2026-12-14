-- Fuel stores only what the user produces; challenges are static code.

-- One in-progress design per challenge (autosaved).
CREATE TABLE attempts (
  challenge_id TEXT PRIMARY KEY,
  design TEXT NOT NULL,            -- DesignV2 JSON, validated by designSchema
  updated_at TEXT NOT NULL         -- ISO-8601 UTC
);

-- Every evaluation run, newest last.
CREATE TABLE evaluations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challenge_id TEXT NOT NULL,
  design_hash TEXT NOT NULL,       -- stableHash of nodes + edges
  passed INTEGER NOT NULL CHECK (passed IN (0, 1)),
  metrics TEXT NOT NULL,           -- {p95Ms, successRate, costPerHour}
  created_at TEXT NOT NULL
);
CREATE INDEX evaluations_challenge ON evaluations (challenge_id, id);

-- Named designs from the free simulator.
CREATE TABLE sandbox_designs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  design TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
