-- The first tables: accounts, and the record of every model call.
-- SQLite dialect only (docs/engineering.md). Times are Unix milliseconds.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  -- IANA time zone name reported by the browser at sign-in, for example
  -- "Europe/Dublin". The daily ceiling resets at this student's own midnight,
  -- so that "Back tomorrow morning" is true wherever they are.
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at INTEGER NOT NULL
);

-- One row per call to a model, written by the single entry point in
-- src/app/model-entry.ts. It serves two purposes: the daily ceiling counts
-- rows here, and the public ledger will sum the costs.
CREATE TABLE model_calls (
  id TEXT PRIMARY KEY,
  -- Set to NULL when the account is deleted. The row holds no content, only
  -- counts and cost, and the ledger still needs the cost after the student is
  -- gone.
  user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  -- What the call was for. 'look' is a tap on "Show my working".
  purpose TEXT NOT NULL,
  model TEXT NOT NULL,
  -- 1 when the call was made ahead of a tap ("prepared ahead"), else 0.
  prepared INTEGER NOT NULL DEFAULT 0,
  -- 1 when the call uses up one of the student's looks for the day. Set back
  -- to 0 when the companion could not finish reading (docs/spec.md, "出错时").
  counts_toward_ceiling INTEGER NOT NULL,
  -- The student's local date when the call started, as YYYY-MM-DD.
  ceiling_day TEXT NOT NULL,
  -- 'started', then one of 'finished', 'failed', 'cancelled'.
  status TEXT NOT NULL,
  input_tokens INTEGER,
  output_tokens INTEGER,
  -- Millionths of a US dollar, so sums stay exact integers.
  cost_micro_usd INTEGER,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE INDEX model_calls_ceiling ON model_calls (user_id, ceiling_day)
WHERE counts_toward_ceiling = 1;
