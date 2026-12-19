-- A whole paper worked straight through, and the companion's review of it
-- (docs/milestones.md, step nine; docs/spec.md, "整张卷子"; boards: WholeKeep,
-- WholeScreen, WholeReview).
--
-- Once a paper is kept, the student is asked once what to do with it:
--   'through'  all of it in one go, with the companion quiet until they say
--              they are done;
--   'steps'    a bit at a time: the list of its questions, as before.
-- NULL until they have said.
ALTER TABLE papers ADD COLUMN way TEXT;

-- For a paper worked straight through: the place of the question that was
-- open last, which is where the student is put back after leaving
-- ("Leave, keep my place").
ALTER TABLE papers ADD COLUMN place INTEGER;

-- When the student said "I'm done". From then on the paper's questions are
-- ordinary questions again, and the companion looks at each of them.
ALTER TABLE papers ADD COLUMN done_at INTEGER;

-- The review, as the companion wrote it, in the format of
-- src/app/review.ts, and when. NULL until it has been written.
ALTER TABLE papers ADD COLUMN review TEXT;
ALTER TABLE papers ADD COLUMN reviewed_at INTEGER;

-- When the student first wrote on the question, on any try; NULL while
-- nothing has been saved for it. The paper's row of question numbers marks
-- the ones with working, and the review tells a question left blank from
-- one the companion did not get to read.
ALTER TABLE questions ADD COLUMN written_at INTEGER;

-- The student flagged the question to come back to, while working straight
-- through a paper.
ALTER TABLE questions ADD COLUMN flagged INTEGER NOT NULL DEFAULT 0;
