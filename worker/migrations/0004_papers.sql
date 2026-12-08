-- Several pages brought in one go: photos of a paper, or the pages of a PDF
-- (docs/milestones.md, step two). The browser turns whatever was chosen into
-- one image per page and sends the pages one at a time.

CREATE TABLE papers (
  id TEXT PRIMARY KEY,
  -- Deleting an account deletes its papers. The files are removed by a
  -- background job, since the database cannot reach file storage.
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- How many pages the browser said it would send.
  page_count INTEGER NOT NULL,
  -- 'arriving': pages are still being sent, or some never came.
  -- 'arrived':  the set of pages is settled, either because every page came
  --             or because the student chose to carry on without the rest.
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX papers_user ON papers (user_id, created_at);

-- One page of a paper. Two images are kept: the page as the student brought
-- it, which is what they are shown, and the same page with a ruler down its
-- left edge, which is what the model reads positions from
-- (worker/src/app/cut.ts). The backend cannot draw, so the browser makes both.
CREATE TABLE paper_pages (
  paper_id TEXT NOT NULL REFERENCES papers (id) ON DELETE CASCADE,
  -- Counted from 1, in the order the pages were chosen.
  number INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  ruled_key TEXT NOT NULL,
  -- Pixels of the page image, without the ruler.
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  arrived_at INTEGER NOT NULL,
  PRIMARY KEY (paper_id, number)
);

-- How many pages a student has brought on one of their days. It is a count
-- of its own, not a sum over `papers`, so that deleting a paper does not
-- hand the pages back: what the limit guards is the reading, which has
-- happened by then.
CREATE TABLE page_days (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- The student's own calendar day, "2026-12-09".
  day TEXT NOT NULL,
  pages INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);
