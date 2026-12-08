-- Reading a paper: once its pages are settled, a background job shows them
-- to the model, which says where each question is (worker/src/app/cut.ts).
--
-- `papers.status` gains four values after 'arriving' and 'arrived':
--   'reading'  the job has taken the paper and the model is being asked
--   'cut'      the model found at least one question; `cut` holds its reply
--   'none'     the model found no question on the pages
--   'unread'   the model could not be asked, or its reply could not be used;
--              the student can ask for another try

-- The questions the model found, as JSON in the shape of `Cut` in
-- worker/src/app/cut.ts, with the papers' own page numbers. It is kept as
-- one piece because it is only ever read whole.
ALTER TABLE papers ADD COLUMN cut TEXT;

-- When the job took the paper, in Unix milliseconds. A job that dies
-- mid-read leaves the paper 'reading' for good; with this the page can tell
-- a read that is under way from one that will never finish.
ALTER TABLE papers ADD COLUMN read_started_at INTEGER;
