-- A question a student brought: one photo, kept exactly as uploaded.
-- The photo itself is in file storage; this row says where.

CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  -- Deleting an account deletes its questions. The files are removed by a
  -- background job, since the database cannot reach file storage.
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- Where the photo is in file storage.
  image_key TEXT NOT NULL,
  -- 'image/jpeg', 'image/png' or 'image/webp'.
  image_type TEXT NOT NULL,
  image_bytes INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

-- The desk lists a student's questions, newest first.
CREATE INDEX questions_user ON questions (user_id, created_at);
