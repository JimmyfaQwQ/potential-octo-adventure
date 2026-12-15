-- Working on paper (docs/milestones.md, step four): the student writes on
-- paper and brings photos of it, and the companion reads the photos.

-- Where the student is working on this question: 1 on paper, 0 on screen.
-- "学生选择在纸上写或在屏幕上写，每道题都可以切换" (docs/spec.md, "带题来"). What was
-- written on screen and what was photographed are both kept when it changes.
ALTER TABLE questions ADD COLUMN on_paper INTEGER NOT NULL DEFAULT 0;

-- One photographed page of a question's working: the page as brought, and
-- the copy the companion is shown, which has a ruler beside its left edge
-- and one above its top edge so that the companion can say where on the page
-- a thing is (docs/decisions.md, "第四步的界面"). The browser makes both.
CREATE TABLE working_pages (
  question_id TEXT NOT NULL REFERENCES questions (id) ON DELETE CASCADE,
  -- Counted from 1, in the order the pages were brought.
  number INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  ruled_key TEXT NOT NULL,
  -- Pixels of the page image, without the rulers.
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  -- Unix milliseconds. A page sent again in the same place gets a new time,
  -- which is how a changed page is told from the one the companion saw.
  arrived_at INTEGER NOT NULL,
  PRIMARY KEY (question_id, number)
);

-- The companion's last answer about the photographed working, and the pages
-- it was about: each page's number and arrival time, as "1:1765880000000,2:…".
-- The page shows that answer's notes on the photos for as long as the photos
-- are the ones it saw, and the next look tells the companion what it said.
-- Working written on screen keeps the same two things inside its saved page
-- (web/src/canvas/saved-page.ts); photos have no such page to keep them in.
ALTER TABLE questions ADD COLUMN paper_answer TEXT;
ALTER TABLE questions ADD COLUMN paper_seen TEXT;
