-- Signing in with an emailed six-digit code. Times are Unix milliseconds.

-- The one code that currently works for an email address. Asking for a new
-- code replaces the row, so an older code stops working.
CREATE TABLE login_codes (
  email TEXT PRIMARY KEY,
  -- SHA-256 of "<email>:<code>". A six-digit code is easy to guess offline,
  -- so the hash only keeps codes out of casual sight; what protects an
  -- account is the small number of tries and the short life of a code.
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  -- Counts down on every wrong guess. At 0 the code is dead.
  tries_left INTEGER NOT NULL
);

-- One row per code sent, kept for a day. Two limits count rows here: codes
-- sent to one email address, and codes requested from one network address.
-- `key` is "email:<address>" or "from:<network address>".
CREATE TABLE login_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);

CREATE INDEX login_sends_key ON login_sends (key, sent_at);

-- A signed-in browser. The cookie holds a random token; only its SHA-256 is
-- stored, so a copy of this table cannot be used to sign in.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX sessions_user ON sessions (user_id);
