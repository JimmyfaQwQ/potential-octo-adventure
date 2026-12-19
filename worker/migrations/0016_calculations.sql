-- How a student's calculations come out (docs/milestones.md, step eight;
-- docs/decisions.md, "伴侣对学生的了解", 2026-12-20). When the method on a
-- page is whole and only the numbers are left, the companion either lets
-- the student go on or asks them to take it all the way to a number. Which
-- one depends on how many tries in a row it has lately seen them carry a
-- calculation through to a right number, and those tries are counted here.
--
-- One row for a try in which the companion saw a worked-out number: 'right'
-- when every number on the page was, 'wrong' when one was not. A try that
-- showed a wrong number stays wrong, also after the student has put it right
-- with the companion's help: what they reached on their own is what counts.
-- Kept only for a student who asked the companion to remember how they
-- work, and deleted with everything else it knows. Times are Unix
-- milliseconds.
CREATE TABLE calculations (
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  try_number INTEGER NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  result TEXT NOT NULL,
  -- When the companion looked and saw it.
  at INTEGER NOT NULL,
  PRIMARY KEY (question_id, try_number)
);

CREATE INDEX calculations_of_user ON calculations (user_id, at);
