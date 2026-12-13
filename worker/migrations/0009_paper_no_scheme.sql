-- A student can say that they have no mark scheme for a paper. The
-- companion tells a student once per question that it has no mark scheme to
-- go by (board: NoScheme); for a paper of a dozen questions that is a dozen
-- times the same sentence to someone who has already answered it. Once this
-- is set, the questions of the paper leave that sentence out.
--
-- It only quiets the sentence: a mark scheme can still be brought, for the
-- paper or for one of its questions, and bringing one for the paper clears it.
ALTER TABLE papers ADD COLUMN no_scheme INTEGER NOT NULL DEFAULT 0;
