-- A paper's review can offer to explore the idea that went wrong (board:
-- WholeReview, "Want me to help?"; docs/milestones.md, step eleven). When the
-- student answered "Not now", in Unix milliseconds: the offer is put away
-- for this review and is not made again. NULL while they have not.
ALTER TABLE papers ADD COLUMN help_put_away_at INTEGER;
