-- A trip the traveler picked, plus the work done on it. There are no accounts yet:
-- `id` is an unguessable UUID that works as the share link (read access), and the
-- edit key (only its hash is stored) is the secret that lets the owner change or delete it.
CREATE TABLE saved_trips (
  id            uuid PRIMARY KEY,
  edit_key_hash text        NOT NULL,
  data          jsonb       NOT NULL,  -- { trip, option, plan }
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX saved_trips_updated_at_idx ON saved_trips (updated_at);
