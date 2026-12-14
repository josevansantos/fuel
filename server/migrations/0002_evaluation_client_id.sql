-- An evaluation the browser could not confirm is sent again later. The id the
-- browser gives it lets the API record it once even if the first POST arrived.
-- Additive only: a process still on 0001 keeps inserting with client_id NULL.
ALTER TABLE evaluations ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX evaluations_client_id ON evaluations (challenge_id, client_id) WHERE client_id IS NOT NULL;
