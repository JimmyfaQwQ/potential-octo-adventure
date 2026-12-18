-- The companion keeps its list about a student inside the look, the call
-- that answers "Show my working" (docs/milestones.md, step seven;
-- docs/decisions.md, "伴侣对学生的了解", 2026-12-18). Until now a background
-- job went through each try once it was over and asked a second model what
-- the companion's replies to it added (0014_noticing.sql). That job is gone,
-- and with it what only it used.

-- The claim that a try had been gone through, so that a second delivery of
-- the job did not pay for it again. A look writes its entries itself, one for
-- a line in a try (the primary key of observation_evidence).
DROP TABLE noticed_tries;

-- The mark that one job at a time was adding to a student's list.
ALTER TABLE users DROP COLUMN noticing_since;

-- From when on tries counted, for a job that went back over tries already
-- made. A look adds to the list only while it carries the list, which it
-- does from the first look after the student said yes.
ALTER TABLE users DROP COLUMN remembers_from;
