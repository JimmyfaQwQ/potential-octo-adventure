import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

/** The parts that share a main part, "(a)": its smaller parts, or the main part alone. */
interface Group {
  /** "(a)". */
  head: string;
  /** True when the parts are smaller parts of the head, "(a)(i)"; false when the head is itself the one part. */
  split: boolean;
  parts: { part: Part; short: string }[];
}

/**
 * The parts in the frames they are shown in: one frame for each main part, in
 * the order printed. A label is "(a)" or "(a)(ii)"; what is left after the
 * first pair of brackets is what the part is called inside its frame.
 */
function grouped(parts: Part[]): Group[] {
  const groups: Group[] = [];
  for (const part of parts) {
    const end = part.label.indexOf(")") + 1;
    const head = end > 0 ? part.label.slice(0, end) : part.label;
    const rest = part.label.slice(head.length);
    let group = groups.at(-1);
    if (!group || group.head !== head) {
      group = { head, split: false, parts: [] };
      groups.push(group);
    }
    if (rest !== "") group.split = true;
    group.parts.push({ part, short: rest === "" ? head : rest });
  }
  return groups;
}

interface Props {
  questionId: string;
  parts: Part[];
  /** The companion had to guess a label or a number of marks when it read the question. */
  unsure: boolean;
  /** The label of the part the student is on. */
  current: string | undefined;
  onCurrent: (label: string) => void;
  /** The question's short name, when it has been read. */
  title?: string | null;
  /** The labels of the parts that have something written under them. */
  started: readonly string[];
  /** The student has checked the parts; these are the question's parts from now on. */
  onChecked: (parts: Part[]) => void;
  /** Opens the chooser for the question's mark scheme. Left out once the question has one, or one is on its way. */
  onAddScheme?: () => void;
}

/**
 * The parts of the question, under its picture (docs/decisions.md, "第三步").
 *
 * Usually a small control that floats over the foot of the question: the
 * part the student is on with its marks, and a step back and forward on
 * either side. Pressing the part opens the list of the question's parts:
 * the question's name and what it is worth, then a row for each main part
 * with its smaller parts after it. Every part shows its marks the way the
 * paper prints them, "[2]", and a part with something written under it
 * carries a dot in the ink's colour.
 *
 * When the companion was unsure of what it read, the row's place is taken
 * by a small card of the companion's (board: UploadConfirm, which draws it
 * as a page of its own before the question opens; docs/decisions.md has it
 * here instead, because the question is already open when its parts have
 * been read). The card lists the parts, each with "Change", and "Add a
 * part". Under them, as on the board, it asks for the mark scheme while the
 * question has none; "Not now" puts that away, since the card lies over the
 * question and the strip under the question offers the mark scheme as well
 * (the owner asked for it on 2026-12-11; the words are the ReadFail board's).
 * "That's right" keeps the parts and the row comes back.
 * The student can leave the card alone and work: the paper beside it is not
 * waiting for it.
 */
export function QuestionParts({
  questionId,
  parts,
  unsure,
  current,
  onCurrent,
  onChecked,
  onAddScheme,
  title,
  started,
}: Props) {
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
  /** The list of every part is open over the control. */
  const [listOpen, setListOpen] = useState(false);
  const menu = useRef<HTMLElement>(null);
  /** How much room the open list has: up to the top of the question's column, and across it. */
  const [room, setRoom] = useState<{ maxHeight: number; maxWidth: number }>();

  // Measured as the list opens: a question can have more parts than fit, and the list then wraps and scrolls inside this.
  useLayoutEffect(() => {
    if (!listOpen) return;
    const control = menu.current;
    const column = control?.closest(".question-aside");
    if (!control || !column) return;
    const here = control.getBoundingClientRect();
    const around = column.getBoundingClientRect();
    setRoom({ maxHeight: Math.max(140, here.top - around.top - 20), maxWidth: around.width - 32 });
  }, [listOpen]);

  // The list closes on Escape and on a press anywhere outside it.
  useEffect(() => {
    if (!listOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setListOpen(false);
    const onDown = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setListOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [listOpen]);
  const [failed, setFailed] = useState(false);
  /** "Not now" on "Got the mark scheme?": put away for as long as this card is up. */
  const [schemeLater, setSchemeLater] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  // The fields open on the part's label, ready to type over.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` is what says a part's fields were just opened
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [open]);

  if (!unsure) {
    if (parts.length === 0) return null;
    const at = parts.findIndex((part) => part.label === current);
    const here = parts[at];
    const groups = grouped(parts);
    const anySplit = groups.some((group) => group.split);
    const total = parts.reduce((sum, part) => sum + (part.marks ?? 0), 0);
    return (
      <nav className="question-parts" aria-label={drafts.partsLabel} ref={menu}>
        {listOpen && (
          <div className="question-parts-menu" style={room}>
            {/* What the list is of: the question by its name, and what it is worth in all. */}
            {(title || total > 0) && (
              <div className="question-parts-title">
                <span>{title}</span>
                {total > 0 && <span className="question-part-marks">{fromBoards.parts.marks(total)}</span>}
              </div>
            )}
            <div
              className={anySplit ? "question-parts-rows" : "question-parts-rows question-parts-rows-flat"}
            >
              {groups.map((group) => {
                const first = (group.parts[0] as Group["parts"][number]).part;
                const holds = group.parts.some(({ part }) => part.label === current);
                return (
                  <div className="question-parts-group" key={group.head}>
                    {/*
                      Every row starts with its main part, and it is always a button. A main part
                      with smaller parts goes to the first of them; one without is itself the part.
                    */}
                    <button
                      className="question-parts-item question-parts-main"
                      type="button"
                      aria-current={!group.split && holds ? "true" : undefined}
                      data-holds={group.split && holds ? "true" : undefined}
                      data-started={!group.split && started.includes(first.label) ? "true" : undefined}
                      aria-label={group.split ? group.head : fromBoards.parts.part(first.label, first.marks)}
                      onClick={() => {
                        setListOpen(false);
                        onCurrent(first.label);
                      }}
                    >
                      {group.head}
                      {!group.split && first.marks !== null && (
                        <span className="question-parts-worth">{fromBoards.parts.printed(first.marks)}</span>
                      )}
                    </button>
                    {group.split && (
                      <div className="question-parts-cells">
                        {group.parts.map(({ part, short }) => (
                          <button
                            className="question-parts-item"
                            type="button"
                            key={part.label}
                            aria-current={part.label === current ? "true" : undefined}
                            data-started={started.includes(part.label) ? "true" : undefined}
                            aria-label={fromBoards.parts.part(part.label, part.marks)}
                            onClick={() => {
                              setListOpen(false);
                              onCurrent(part.label);
                            }}
                          >
                            {short}
                            {part.marks !== null && (
                              <span className="question-parts-worth">
                                {fromBoards.parts.printed(part.marks)}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div className="question-parts-bar">
          <button
            className="question-parts-step"
            type="button"
            aria-label={drafts.previousPart}
            disabled={at <= 0}
            onClick={() => onCurrent((parts[at - 1] as Part).label)}
          >
            ‹
          </button>
          <button
            className="question-parts-current"
            type="button"
            aria-expanded={listOpen}
            aria-label={here ? fromBoards.parts.part(here.label, here.marks) : drafts.partsLabel}
            onClick={() => setListOpen((open) => !open)}
          >
            <span className="question-parts-name">{here?.label}</span>
            {here && here.marks !== null && (
              <span className="question-part-marks">{fromBoards.parts.marks(here.marks)}</span>
            )}
            <span className="question-parts-caret" aria-hidden="true" />
          </button>
          <button
            className="question-parts-step"
            type="button"
            aria-label={drafts.nextPart}
            disabled={at < 0 || at >= parts.length - 1}
            onClick={() => onCurrent((parts[at + 1] as Part).label)}
          >
            ›
          </button>
        </div>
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
      {onAddScheme && !schemeLater && (
        <div className="question-parts-scheme">
          <div className="question-parts-scheme-words">
            <div className="question-parts-scheme-title">{fromBoards.gotMarkScheme.title}</div>
            <p>{fromBoards.gotMarkScheme.text}</p>
          </div>
          <div className="question-parts-scheme-actions">
            <button className="button-quiet" type="button" onClick={onAddScheme}>
              {fromBoards.gotMarkScheme.add}
            </button>
            <button className="question-parts-link" type="button" onClick={() => setSchemeLater(true)}>
              {fromBoards.readFail.notNow}
            </button>
          </div>
        </div>
      )}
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
