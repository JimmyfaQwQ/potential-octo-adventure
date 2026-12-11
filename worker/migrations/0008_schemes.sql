-- A mark scheme a student brought for a question or for a paper
-- (docs/milestones.md, step three: "带评分标准"). Its pages come in like the
-- pages of a paper, one image each with a ruled copy. A background job then
-- finds which strips of which pages mark each question, and a second job per
-- question copies out the marking points (app/read-scheme.ts).
--
-- Unlike a paper's pages, a mark scheme's pages are kept: the student is
-- later shown their own mark scheme as they brought it (board: MarkSchemeView).

CREATE TABLE schemes (
  id TEXT PRIMARY KEY,
  -- Deleting an account deletes its mark schemes. The files are removed by a
  -- background job, since the database cannot reach file storage.
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- What it was brought for: exactly one of the two is set. "学生从哪个入口上传，
  -- 决定默认把内容当作什么" (docs/spec.md, "带题来"): brought from a paper's page it
  -- is that paper's mark scheme, from a question's page that question's.
  paper_id TEXT REFERENCES papers (id) ON DELETE CASCADE,
  question_id TEXT REFERENCES questions (id) ON DELETE CASCADE,
  -- How many pages the browser said it would send.
  page_count INTEGER NOT NULL,
  -- 'arriving': pages are still being sent.
  -- 'arrived':  every page came; waiting to be read.
  -- 'reading':  a job has taken it and the model is being asked.
  -- 'read':     at least one question was found in it; `question_schemes`
  --             says which.
  -- 'none':     the marking of the question, or of any of the paper's
  --             questions, was not found on the pages.
  -- 'unread':   the model could not be asked, or its reply could not be
  --             used; the student can ask for another try.
  status TEXT NOT NULL,
  -- When the job took it, in Unix milliseconds, to tell a read under way
  -- from one that died with its job.
  read_started_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX schemes_paper ON schemes (paper_id) WHERE paper_id IS NOT NULL;
CREATE INDEX schemes_question ON schemes (question_id) WHERE question_id IS NOT NULL;

-- One page of a mark scheme: the page as brought, and the same page with the
-- ruler the model reads positions from, exactly as `paper_pages`.
CREATE TABLE scheme_pages (
  scheme_id TEXT NOT NULL REFERENCES schemes (id) ON DELETE CASCADE,
  -- Counted from 1, in the order the pages were chosen.
  number INTEGER NOT NULL,
  image_key TEXT NOT NULL,
  ruled_key TEXT NOT NULL,
  -- Pixels of the page image, without the ruler.
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  arrived_at INTEGER NOT NULL,
  PRIMARY KEY (scheme_id, number)
);

-- The piece of a mark scheme that marks one question. A question has at
-- most one: a mark scheme brought later for the same question takes its place.
CREATE TABLE question_schemes (
  question_id TEXT PRIMARY KEY REFERENCES questions (id) ON DELETE CASCADE,
  scheme_id TEXT NOT NULL REFERENCES schemes (id) ON DELETE CASCADE,
  -- The question's number as the mark scheme prints it, which is how the
  -- model is told whose marking points to copy out.
  number TEXT NOT NULL,
  -- Where the question's marking is, as JSON in the shape of `Strip[]` in
  -- worker/src/app/cut.ts, with the mark scheme's own page numbers.
  strips TEXT NOT NULL,
  -- The marking points of each part, as JSON in the shape of `SchemePart[]`
  -- in worker/src/app/scheme.ts. NULL until they have been read.
  parts TEXT,
  -- 'waiting': found in the mark scheme, points not read yet.
  -- 'reading': a job has taken it.
  -- 'read':    `parts` holds the points.
  -- 'failed':  the model could not be reached or its reply could not be
  --            used; the student can ask for another try.
  status TEXT NOT NULL
);

CREATE INDEX question_schemes_scheme ON question_schemes (scheme_id);
