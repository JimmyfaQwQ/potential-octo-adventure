import { describe, expect, it } from "vitest";
import {
  changesSince,
  liftClearOfCard,
  type Note,
  placeNotes,
  type ScreenBox,
  sentLines,
} from "../src/canvas/notes";
import type { PageLine } from "../src/canvas/page-image";
import { decodeSavedPage, encodeSavedPage } from "../src/canvas/saved-page";
import type { TypedText } from "../src/canvas/typed";
import { readAnswer } from "../src/look";

const line = (number: number, strokeIds: number[], typedIds: number[] = []): PageLine => ({
  number,
  rect: [0, number * 40, 200, number * 40 + 24],
  strokeIds,
  typedIds,
});

const typed: TypedText[] = [{ id: 1, x: 0, y: 80, text: "W = Ep - Ek" }];

describe("the companion's notes and the lines they belong to", () => {
  // The page as it was sent: two lines of ink, then a typed line.
  const sent = sentLines([line(1, [1, 2]), line(2, [3]), line(3, [], [1])], typed);
  const notes: Note[] = [
    { text: "what unit is this?", arrow: true, ...sent[0] },
    { text: "balance first", arrow: true, ...sent[2] },
  ] as Note[];

  it("remembers what each printed line was made of", () => {
    expect(sent).toEqual([
      { strokes: [1, 2], typed: [] },
      { strokes: [3], typed: [] },
      { strokes: [], typed: [{ id: 1, text: "W = Ep - Ek" }] },
    ]);
  });

  it("keeps a note with its line when lines are renumbered or moved", () => {
    // A new line was written above, so every number went up by one.
    const now = [line(1, [9]), line(2, [1, 2]), line(3, [3]), line(4, [], [1])];
    const placed = placeNotes(notes, now, typed);
    expect(placed.map((each) => each.note.text)).toEqual(["what unit is this?", "balance first"]);
    expect(placed[0]?.rect).toEqual(now[1]?.rect);
  });

  it("drops a note when its line lost a stroke, gained one, or had its typed words changed", () => {
    const lost = placeNotes(notes, [line(1, [1]), line(2, [3]), line(3, [], [1])], typed);
    expect(lost.map((each) => each.note.text)).toEqual(["balance first"]);

    const gained = placeNotes(notes, [line(1, [1, 2, 7]), line(2, [3]), line(3, [], [1])], typed);
    expect(gained.map((each) => each.note.text)).toEqual(["balance first"]);

    const retyped = [{ id: 1, x: 0, y: 80, text: "W = Ep - Ek = 1.3 J" }];
    const changed = placeNotes(notes, [line(1, [1, 2]), line(2, [3]), line(3, [], [1])], retyped);
    expect(changed.map((each) => each.note.text)).toEqual(["what unit is this?"]);
  });
});

describe("an answer that is still arriving", () => {
  it("shows a sentence as it grows, and holds a note back until its line has ended", () => {
    const growing = readAnswer("good: You wrote the energy bal", false);
    expect(growing.lines).toEqual([{ tag: "good", text: "You wrote the energy bal" }]);

    const half = readAnswer("good: You wrote the balance first.\nnote 1: what un", false);
    expect(half.lines.map((each) => each.tag)).toEqual(["good"]);

    const ended = readAnswer("good: You wrote the balance first.\nnote 1: what unit is this?\n", false);
    expect(ended.lines.map((each) => each.tag)).toEqual(["good", "note"]);
  });

  it("says which reply a whole answer is, and that an answer outside the format is none", () => {
    expect(readAnswer("good: a\ntry: b\nnote 2: c", true).shape).toBe("direction");
    expect(readAnswer("complete: Nothing I'd change.", true).shape).toBe("complete");
    expect(readAnswer("safety:", true).shape).toBe("safety");
    expect(readAnswer("answer_only: I can only see your answer on this page.", true).shape).toBe(
      "answer_only",
    );
    expect(readAnswer("Sure! The answer is 1.3 J.", true).shape).toBeNull();
  });
});

describe("what changed since the companion last looked", () => {
  const before = sentLines([line(1, [1, 2]), line(2, [3]), line(3, [], [1])], typed);

  it("finds nothing when the page is as it was, even with its lines moved or renumbered", () => {
    const now = sentLines([line(1, [3]), line(2, [2, 1]), line(3, [], [1])], typed);
    expect(changesSince(before, now)).toEqual({ changed: [], removed: false });
  });

  it("gives the printed numbers of lines that are new, by the numbers of the page being sent", () => {
    const now = sentLines(
      [line(1, [9]), line(2, [1, 2]), line(3, [3]), line(4, [], [1]), line(5, [10])],
      typed,
    );
    expect(changesSince(before, now)).toEqual({ changed: [1, 5], removed: false });
  });

  it("counts a line that was written into, or retyped, as changed and its old form as gone", () => {
    const wrote = sentLines([line(1, [1, 2, 7]), line(2, [3]), line(3, [], [1])], typed);
    expect(changesSince(before, wrote)).toEqual({ changed: [1], removed: true });

    const retyped = [{ id: 1, x: 0, y: 80, text: "W = Ep - Ek = 1.3 J" }];
    const now = sentLines([line(1, [1, 2]), line(2, [3]), line(3, [], [1])], retyped);
    expect(changesSince(before, now)).toEqual({ changed: [3], removed: true });
  });

  it("says so when writing was only rubbed out", () => {
    const now = sentLines([line(1, [1, 2]), line(2, [], [1])], typed);
    expect(changesSince(before, now)).toEqual({ changed: [], removed: true });
  });
});

describe("a saved page with the companion's notes", () => {
  it("keeps the last look, so a second look can be told about it after a reload", () => {
    const last = { answer: "good: a\ntry: b", lines: [{ strokes: [1, 2], typed: [{ id: 1, text: "85" }] }] };
    const saved = decodeSavedPage(
      encodeSavedPage(new Uint8Array([1, 0, 0]), [], { notes: [], looked: true, last }),
    );
    expect(saved.companion.last).toEqual(last);

    const none = decodeSavedPage(
      encodeSavedPage(new Uint8Array([1, 0, 0]), [], { notes: [], looked: false }),
    );
    expect(none.companion.last).toBeUndefined();
  });

  const ink = new Uint8Array([1, 0, 0]);
  const companion = {
    notes: [{ text: "what unit is this?", arrow: true, strokes: [1, 2], typed: [{ id: 1, text: "85" }] }],
    looked: true,
  };

  it("comes back with its notes and with whether the companion has looked", () => {
    const saved = decodeSavedPage(encodeSavedPage(ink, typed, companion));
    expect(saved.typed).toEqual(typed);
    expect(saved.companion).toEqual(companion);
    expect(Array.from(saved.ink)).toEqual([1, 0, 0]);
  });

  it("still opens a page saved when only typed lines were kept", () => {
    const json = new TextEncoder().encode(JSON.stringify(typed));
    const old = new Uint8Array(6 + json.length + ink.length);
    old[0] = 255;
    old[1] = 1;
    new DataView(old.buffer).setUint32(2, json.length, true);
    old.set(json, 6);
    old.set(ink, 6 + json.length);

    const saved = decodeSavedPage(old);
    expect(saved.typed).toEqual(typed);
    expect(saved.companion).toEqual({ notes: [], looked: false });
  });

  it("drops a note that is not a note", () => {
    const odd = {
      notes: [{ text: "fine", arrow: false, strokes: [1], typed: [] }, { text: 3 }],
      looked: true,
    };
    const saved = decodeSavedPage(encodeSavedPage(ink, [], odd as typeof companion));
    expect(saved.companion.notes).toEqual([{ text: "fine", arrow: false, strokes: [1], typed: [] }]);
  });
});

describe("moving the page so the card does not cover the notes", () => {
  // A 1024 by 700 paper with a 380 by 400 card in its bottom right corner.
  const paper: ScreenBox = [0, 0, 1024, 700];
  const card: ScreenBox = [620, 276, 1000, 676];
  const note = (top: number, left = 500, right = 760): ScreenBox => [left, top, right, top + 30];

  it("does not move when no note is under the card", () => {
    expect(liftClearOfCard([note(40), note(80)], card, paper)).toEqual({ lift: 0, clear: true });
    // Under the card's height but left of it.
    expect(liftClearOfCard([note(400, 100, 400)], card, paper)).toEqual({ lift: 0, clear: true });
  });

  it("moves up just far enough to bring the lowest covered note out", () => {
    // The card's top less the margin is 260; the lowest covered note ends at 330.
    expect(liftClearOfCard([note(120), note(300)], card, paper)).toEqual({ lift: 260 - 330, clear: true });
  });

  it("never pushes a note's line out of the top of the paper", () => {
    // Clearing the note at 600 would take 370px; the top note at 100 can only go up 84px.
    // and says the notes are not all clear, so the card can make itself shorter.
    expect(liftClearOfCard([note(100), note(600)], card, paper)).toEqual({ lift: 16 - 100, clear: false });
  });

  it("does not move down", () => {
    expect(liftClearOfCard([note(-50), note(300)], card, paper)).toEqual({ lift: 0, clear: false });
  });
});
