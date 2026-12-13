-- Where a question stands for its student (docs/milestones.md, step three;
-- docs/decisions.md: "一道题在两种情况下算做完", "跳过的题留在桌面上标 Skipped").
-- Times are Unix milliseconds.

-- "Skip for now" in the Stuck menu: the question goes back to the desk as it
-- is. NULL again once the student undoes the skip or writes on the page.
ALTER TABLE questions ADD COLUMN skipped_at INTEGER;

-- When this try at the question ended, and how:
--   'mark_scheme'  the student asked to see the whole mark scheme. From then
--                  on the question shows the working beside the mark scheme
--                  (board: MarkSchemeView) and the page is not written on.
-- NULL while the question is still being worked on.
ALTER TABLE questions ADD COLUMN done_at INTEGER;
ALTER TABLE questions ADD COLUMN done_by TEXT;
