-- The companion's "How's it going?" (board: PracticeCheckin;
-- docs/spec.md, "伴侣的角落"; docs/milestones.md, step twelve).

-- When the companion asked it on this question, in Unix milliseconds. It asks
-- at most once a question, so once this is set it does not ask again, on a
-- new try either. NULL while it has not asked.
ALTER TABLE questions ADD COLUMN checked_in_at INTEGER;

-- "Check in when I pause" in Settings (board: Settings): 1 while it is on.
ALTER TABLE users ADD COLUMN checks_in INTEGER NOT NULL DEFAULT 1;
