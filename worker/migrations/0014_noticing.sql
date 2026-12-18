-- What the companion notices about a student (docs/milestones.md, step six;
-- docs/spec.md, "Profile" and "新用户": "学生离开第一道题时，伴侣问一次是否记住
-- 他的做法；同意后才建立 profile").
--
-- The companion's replies to a try are kept with the try. When a try is
-- over, a background job shows them to a model together with the list of
-- observations as it stands, and keeps what the model says the try adds
-- (src/app/notice.ts). Times are Unix milliseconds.

-- Whether the student has asked the companion to remember how they work:
-- NULL while they have not been asked, 1 for yes, 0 for no.
ALTER TABLE users ADD COLUMN remembers INTEGER;

-- From when on tries count. Only tries the companion last looked at after
-- this are gone through. 0 when the student said yes the first time they
-- were asked, so that the question they were asked on counts; the time of
-- the change when they switch remembering on later, or clear what is known,
-- so that what came before stays out.
ALTER TABLE users ADD COLUMN remembers_from INTEGER NOT NULL DEFAULT 0;

-- Set while a job is going through this student's tries, so that two jobs
-- do not add to one list at the same time. A job that died leaves it set;
-- it is taken over once it is old (src/app/notice.ts).
ALTER TABLE users ADD COLUMN noticing_since INTEGER;

-- Every reply the companion gave about a student's working, in order. Until
-- now only the last one was kept, in the page of ink or on the question's
-- row. A reply that pointed at a slip the student then put right is exactly
-- what shows how they work on their own, so each one is kept. Only replies
-- about the working are here: a direction, or that nothing needs changing.
CREATE TABLE looks (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  try_number INTEGER NOT NULL,
  at INTEGER NOT NULL,
  -- In the format of src/app/feedback-format.ts.
  answer TEXT NOT NULL
);

CREATE INDEX looks_of_try ON looks (question_id, try_number, at);

-- The tries that have been gone through. A try is gone through once, so a
-- row here is also the claim that stops a second delivery of the job from
-- paying for the same try again.
--   'noticing'  the model is being asked
--   'done'      what it said has been kept
--   'failed'    the model failed or said nothing usable; the try is left out
CREATE TABLE noticed_tries (
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  try_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (question_id, try_number)
);

-- One thing the companion has noticed about how a student works: a sentence
-- to the student ("Units tend to slip when the numbers go in."). The
-- student reads these on the page "What I know about you". A line the
-- student calls not right is deleted, and its evidence with it
-- (docs/decisions.md, "伴侣对学生的了解").
CREATE TABLE observations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX observations_of_user ON observations (user_id, created_at);

-- Where an observation comes from: one row for each try that showed it
-- ('seen') or gave it its chance and did not show it ('gone'), with a few
-- words on what stood on the page. Deleting a question takes its evidence
-- with it.
CREATE TABLE observation_evidence (
  observation_id TEXT NOT NULL REFERENCES observations (id) ON DELETE CASCADE,
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  try_number INTEGER NOT NULL,
  kind TEXT NOT NULL,
  what TEXT NOT NULL,
  -- When the companion last looked at that try.
  at INTEGER NOT NULL,
  PRIMARY KEY (observation_id, question_id, try_number)
);

CREATE INDEX observation_evidence_of_question ON observation_evidence (question_id);
