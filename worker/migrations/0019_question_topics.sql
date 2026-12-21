-- Which topic of the syllabus a question is on (docs/milestones.md, step
-- eleven; docs/spec.md, "学习板块" and "探一探"; boards: PracticeFeedback,
-- MarkSchemeView, Topic, Learn, WholeReview). Times are Unix milliseconds.

-- The topic of each part, read with the parts (src/app/parts.ts): a JSON
-- object from a part's label to a topic's id from the syllabus
-- (src/syllabus.ts). A question without parts has its topic under "". A
-- part the model named no topic for is left out. NULL for a question read
-- before this was kept.
ALTER TABLE questions ADD COLUMN topics TEXT;

-- The part the student was on the last time the companion looked at the
-- working, or when they asked for the whole mark scheme. The page beside
-- the mark scheme offers a closer look at this part's topic.
ALTER TABLE questions ADD COLUMN on_part TEXT;

-- The topic of the part the companion last pointed at something in, and
-- when. The Learn page suggests these topics, the latest first.
ALTER TABLE questions ADD COLUMN pointed_topic TEXT;
ALTER TABLE questions ADD COLUMN pointed_at INTEGER;
