-- What is read off a question's picture once it has been brought: a short
-- name, and its parts with the marks of each (docs/milestones.md, step
-- three; docs/spec.md, "带题来": "把上传的内容转成结构化数据：小问、分值").
-- A background job reads it (app/read-question.ts), so a question opens at
-- once and these arrive a few seconds later.

-- A short name for the desk's list: "Block on a rough incline".
ALTER TABLE questions ADD COLUMN title TEXT;

-- The parts as JSON, in the order printed: [{"label":"(a)","marks":3}, ...].
-- NULL until the question has been read; "[]" for a question without parts.
ALTER TABLE questions ADD COLUMN parts TEXT;

-- How the reading stands:
--   'waiting'  brought, not read yet. Questions from before this table
--              changed stay here; they work as before, without parts.
--   'reading'  a job has taken it.
--   'read'     the parts above are what the picture shows, or the student
--              has checked and corrected them.
--   'unsure'   read, but the model had to guess a label or a number of
--              marks: the student is asked to check ("伴侣对读到的小问和
--              分值拿不准时，请学生确认").
--   'failed'   the model could not be reached or its reply could not be
--              used. The question works as before, without parts.
ALTER TABLE questions ADD COLUMN read_status TEXT NOT NULL DEFAULT 'waiting';
