import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { changedFromBoards, drafts, fromBoards } from "../copy/practice";

/** One part of a question, as it is kept: "(b)(ii)" and its marks. */
export interface Part {
  label: string;
  /** Null when the paper prints none for this part. */
  marks: number | null;
}

/** A part while the student is putting it right: both fields are what is typed. */
interface Draft {
  key: number;
  label: string;
  marks: string;
}

interface Props {
  questionId: string;
  parts: Part[];
  /** The companion had to guess a label or a number of marks when it read the question. */
  unsure: boolean;
  /** The label of the part the student is on. */
  current: string | undefined;
  onCurrent: (label: string) => void;
  /** The student has checked the parts; these are the question's parts from now on. */
  onChecked: (parts: Part[]) => void;
}

/**
 * The parts of the question, under its picture (docs/decisions.md, "第三步").
 *
 * Usually a row: every part by its label, the one the student is on marked
 * and shown with its marks. Pressing another part makes that one current.
 *
 * When the companion was unsure of what it read, the row's place is taken
 * by a small card of the companion's (board: UploadConfirm, which draws it
 * as a page of its own before the question opens; docs/decisions.md has it
 * here instead, because the question is already open when its parts have
 * been read). The card lists the parts, each with "Change", and "Add a
 * part". "That's right" keeps them and the row comes back. The student can
 * leave the card alone and work: the paper beside it is not waiting for it.
 */
export function QuestionParts({ questionId, parts, unsure, current, onCurrent, onChecked }: Props) {
  const nextKey = useRef(parts.length);
  const [drafted, setDrafted] = useState<Draft[]>(() =>
    parts.map((part, key) => ({
      key,
      label: part.label,
      marks: part.marks === null ? "" : String(part.marks),
    })),
  );
  /** The key of the part whose fields are open, if any. */
  const [open, setOpen] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The fields open on the part's label, ready to type over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` is what says a part's fields were just opened
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [open]);

  if (!unsure) {
    if (parts.length === 0) return null;
    return (
      <nav className="question-parts" aria-label={drafts.partsLabel}>
        {parts.map((part) => {
          const here = part.label === current;
          return (
            <button
              className="question-part"
              type="button"
              key={part.label}
              aria-current={here ? "true" : undefined}
              // A part that is not the current one shows its label alone; a screen reader still hears its marks.
              aria-label={fromBoards.parts.part(part.label, part.marks)}
              onClick={() => onCurrent(part.label)}
            >
              {here ? fromBoards.parts.part(part.label, part.marks) : part.label}
            </button>
          );
        })}
      </nav>
    );
  }

  const change = (key: number, with_: Partial<Draft>) =>
    setDrafted((list) => list.map((part) => (part.key === key ? { ...part, ...with_ } : part)));

  /** What the fields say, as parts: a part without a label is not one, and marks that are not a number are none. */
  const read = (): Part[] =>
    drafted
      .filter((part) => /[a-z0-9]/i.test(part.label))
      .map((part) => {
        const marks = Number(part.marks);
        return {
          label: part.label.trim(),
          marks:
            part.marks.trim() !== "" && Number.isInteger(marks) && marks > 0 && marks < 100 ? marks : null,
        };
      });

  async function keep() {
    setBusy(true);
    setFailed(false);
    try {
      const response = await api.questions[":id"].parts.$put({
        param: { id: questionId },
        json: { parts: read() },
      });
      if (!response.ok) throw new Error(`parts: ${response.status}`);
      onChecked((await response.json()).parts);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <section className="question-parts-check" aria-label={drafts.partsLabel}>
      <div className="question-parts-said">
        <span className="question-parts-dot" aria-hidden="true" />
        <p>{fromBoards.parts.unsure}</p>
      </div>
      <ul className="question-parts-list">
        {drafted.map((part) => {
          const marks = Number(part.marks);
          return part.key === open ? (
            <li className="question-parts-row" key={part.key}>
              <form
                className="question-parts-fields"
                onSubmit={(event) => {
                  event.preventDefault();
                  setOpen(undefined);
                }}
                onKeyDown={(event) => event.key === "Escape" && setOpen(undefined)}
              >
                <label>
                  <span>{drafts.partField}</span>
                  <input
                    ref={field}
                    value={part.label}
                    maxLength={12}
                    onChange={(event) => change(part.key, { label: event.target.value })}
                  />
                </label>
                <label>
                  <span>{drafts.marksField}</span>
                  <input
                    className="question-parts-marks"
                    value={part.marks}
                    inputMode="numeric"
                    maxLength={2}
                    onChange={(event) => change(part.key, { marks: event.target.value.replace(/\D/g, "") })}
                  />
                </label>
                <button className="question-parts-link" type="submit">
                  {drafts.partDone}
                </button>
                <button
                  className="question-parts-link"
                  type="button"
                  onClick={() => {
                    setDrafted((list) => list.filter((each) => each.key !== part.key));
                    setOpen(undefined);
                  }}
                >
                  {drafts.partRemove}
                </button>
              </form>
            </li>
          ) : (
            <li className="question-parts-row" key={part.key}>
              <span>
                {fromBoards.parts.part(
                  part.label.trim() === "" ? drafts.partUnnamed : part.label,
                  part.marks !== "" && marks > 0 ? marks : null,
                )}
              </span>
              <button className="question-parts-link" type="button" onClick={() => setOpen(part.key)}>
                {fromBoards.parts.change}
              </button>
            </li>
          );
        })}
      </ul>
      <button
        className="question-parts-link question-parts-add"
        type="button"
        onClick={() => {
          nextKey.current += 1;
          setDrafted((list) => [...list, { key: nextKey.current, label: "", marks: "" }]);
          setOpen(nextKey.current);
        }}
      >
        {fromBoards.parts.add}
      </button>
      {failed && <p className="question-parts-failed">{drafts.partsFailed}</p>}
      <button
        className="companion-primary question-parts-right"
        type="button"
        disabled={busy}
        onClick={() => void keep()}
      >
        {changedFromBoards.thatsRight}
      </button>
    </section>
  );
}
