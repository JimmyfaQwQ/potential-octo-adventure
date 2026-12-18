-- Trying a question again (docs/milestones.md, step five; docs/spec.md,
-- "我的题": "从“之前的”打开一道做完的题……可以在干净的纸上再试一次", "两次都保留").
--
-- A question has one try that is the current one, and the tries before it,
-- which are put away and never change again. What a try is made of stays
-- where it was: the page written on screen is a file, the photographed
-- working is rows of `working_pages` and their files, and how the try stands
-- (skipped, done, what is left to look at, what the companion said about the
-- photos) is on the question's row. Starting another try copies that standing
-- into a row here, and the question's row starts afresh. Nothing is moved:
-- the files and pages of every try are found by the try's number.

-- Which try is the current one, counted from 1. Every question that exists
-- is on its first.
ALTER TABLE questions ADD COLUMN try_number INTEGER NOT NULL DEFAULT 1;

-- When the current try was started, in Unix milliseconds. NULL for the first
-- try, which started when the question was brought.
ALTER TABLE questions ADD COLUMN try_started_at INTEGER;

-- A try that has been put away.
CREATE TABLE question_tries (
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  number INTEGER NOT NULL,
  -- How the try ended:
  --   'mark_scheme'        the student asked to see the whole mark scheme
  --   'nothing_to_change'  the companion would change nothing and the student
  --                        pressed "That's it for now"
  --   'set_aside'          it was not finished: the student started on a
  --                        clean page instead (board: PracticeReturn)
  ended_by TEXT NOT NULL,
  -- When it ended, in Unix milliseconds. For a try that was set aside: when
  -- it was skipped, or else when it was set aside.
  ended_at INTEGER NOT NULL,
  -- As they stood on the question's row (0012_working_on_paper.sql).
  on_paper INTEGER NOT NULL,
  paper_answer TEXT,
  paper_seen TEXT,
  PRIMARY KEY (question_id, number)
);

-- The photographed pages now say which try they belong to. A table's key
-- cannot be changed in place, so the table is made again with the try in it.
CREATE TABLE working_pages_by_try (
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  try_number INTEGER NOT NULL DEFAULT 1,
  -- Counted from 1, in the order the pages were brought.
  number INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  ruled_key TEXT NOT NULL,
  -- Pixels of the page image, without the rulers.
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  -- Unix milliseconds. A page sent again in the same place gets a new time,
  -- which is how a changed page is told from the one the companion saw.
  arrived_at INTEGER NOT NULL,
  PRIMARY KEY (question_id, try_number, number)
);

INSERT INTO working_pages_by_try (question_id, try_number, number, image_key, ruled_key, width, height, arrived_at)
SELECT question_id, 1, number, image_key, ruled_key, width, height, arrived_at FROM working_pages;

DROP TABLE working_pages;

ALTER TABLE working_pages_by_try RENAME TO working_pages;
