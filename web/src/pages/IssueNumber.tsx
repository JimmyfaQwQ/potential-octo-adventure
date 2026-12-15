/** The small number that ties a sentence in the companion's card to its note on the working. */
export function IssueNumber({ number }: { number: number }) {
  return <span className="issue-number">{number}</span>;
}
