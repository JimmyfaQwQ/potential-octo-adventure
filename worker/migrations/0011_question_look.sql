-- What the desk says about a question that has something left to look at
-- (docs/milestones.md, step three: "跳过的、有要看的地方的各有一句"; board:
-- PracticeHome, "To look at: the units in the exponent").

-- What the companion said is left to look at the last time it looked: the
-- few words it writes for the desk (companion/instructions.md, the `desk:`
-- line). NULL when it has not looked, and again once it says there is
-- nothing to change.
ALTER TABLE questions ADD COLUMN to_look_at TEXT;

-- `done_by` (0010_question_tries.sql) gains a second value:
--   'nothing_to_change'  the companion said there was nothing to change in
--                        the question's last part and the student pressed
--                        "That's it for now" (docs/decisions.md: "一道题在两种
--                        情况下算做完"). The question can still be opened
--                        and written on.
