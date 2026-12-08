-- Keeping a paper: once the student has checked where it was cut, each
-- question becomes a row in `questions` with its own picture, exactly like
-- a question brought as one photo, and the paper keeps their order
-- (docs/milestones.md, step two; docs/decisions.md, "推进").
--
-- `papers.status` gains 'kept': the questions are made, and the pages they
-- were cut from have been deleted.

-- The paper's name. "卷子的名字默认用日期，学生可以改" (docs/spec.md, "整张卷子").
ALTER TABLE papers ADD COLUMN name TEXT;

-- A question cut from a paper. All five are NULL for a question brought as
-- one photo. Deleting a paper deletes its questions; their files are removed
-- by the same background job as the paper's.
ALTER TABLE questions ADD COLUMN paper_id TEXT REFERENCES papers (id) ON DELETE CASCADE;
-- Its place in the paper, counted from 1.
ALTER TABLE questions ADD COLUMN position INTEGER;
-- As printed: "1", "12".
ALTER TABLE questions ADD COLUMN number TEXT;
-- Its first few words, for the list the student reads.
ALTER TABLE questions ADD COLUMN words TEXT;
-- Total marks, or NULL when the paper prints none.
ALTER TABLE questions ADD COLUMN marks INTEGER;

-- One question per place in a paper, so sending a place again replaces it.
CREATE UNIQUE INDEX questions_paper ON questions (paper_id, position) WHERE paper_id IS NOT NULL;
