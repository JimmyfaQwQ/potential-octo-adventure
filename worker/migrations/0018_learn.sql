-- Learn: exploring a topic, the picture the companion gives at the end, and
-- the topic's page (docs/milestones.md, step ten; docs/spec.md, "学习板块"
-- and "探一探"; boards: Learn, Syllabus, ExploreText, ExploreEnd, Topic).
-- Times are Unix milliseconds.

-- One exploration of one topic. `topic` is an id from the syllabus
-- (src/syllabus.ts).
CREATE TABLE explorations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  -- How many questions it has, fixed when it starts: the page says
  -- "2 of 4" from the first question on.
  total INTEGER NOT NULL,
  -- The student's own calendar day it started on, as YYYY-MM-DD: a day has
  -- a limit of explorations.
  day TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  -- How the student pictures the topic, as the companion wrote it once the
  -- last question was answered, and what it rests on (a JSON array of
  -- sentences). NULL until then, and for an exploration that was left.
  picture TEXT,
  basis TEXT,
  pictured_at INTEGER,
  -- When the student said "That's not how I think about it". The picture is
  -- off their page from then on.
  taken_down_at INTEGER
);

CREATE INDEX explorations_of_topic ON explorations (user_id, topic, pictured_at);
CREATE INDEX explorations_of_day ON explorations (user_id, day);

-- The questions of an exploration, each written when the one before it was
-- answered. `options` is a JSON array of the answers offered; `picked`
-- counts from 0 and is NULL until the student has answered.
CREATE TABLE exploration_turns (
  exploration_id TEXT NOT NULL REFERENCES explorations (id) ON DELETE CASCADE,
  place INTEGER NOT NULL,
  question TEXT NOT NULL,
  options TEXT NOT NULL,
  picked INTEGER,
  sentence TEXT,
  PRIMARY KEY (exploration_id, place)
);

-- A topic's page that the student has written on. The page itself is in
-- the file store, like a question's page.
CREATE TABLE topic_pages (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  topic TEXT NOT NULL,
  written_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, topic)
);
