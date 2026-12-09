import { describe, expect, it } from "vitest";
import instructions from "../../companion/turning.md?raw";
import { parseTurns, readCorners, TURN_OPENING, turnRequest } from "../src/app/turn";

const whole = [
  [0, 0],
  [100, 0],
  [100, 100],
  [0, 100],
];

describe("what the model is sent to put pages right", () => {
  it("opens with the question, then names each page before its image", () => {
    const page = { mediaType: "image/jpeg" as const, data: new Uint8Array([1]) };
    const request = turnRequest("the instructions", [page, page]);
    expect(request.system).toBe("the instructions");
    expect(request.content.map((part) => (part.type === "text" ? part.text : "image"))).toEqual([
      TURN_OPENING,
      "Page 1:",
      "image",
      "Page 2:",
      "image",
    ]);
  });
});

describe("reading the way up and the corners", () => {
  it("reads the example in the instruction file", () => {
    const example = instructions.split("\n").find((line) => line.startsWith('{"pages":['));
    expect(example).toBeDefined();
    expect(parseTurns(example as string, 2)).toEqual([
      {
        turn: 0,
        corners: [
          [3.5, 2],
          [96, 4.5],
          [98.5, 97],
          [1, 95.5],
        ],
      },
      { turn: 90, corners: whole },
    ]);
  });

  it("gives how far each page was turned clockwise", () => {
    const reply = JSON.stringify({
      pages: [{ top: "up" }, { top: "right" }, { top: "down" }, { top: " Left " }],
    });
    expect(parseTurns(reply, 4)?.map((page) => page.turn)).toEqual([0, 90, 180, 270]);
    expect(parseTurns(`\`\`\`json\n${reply}\n\`\`\``, 4)).toHaveLength(4);
  });

  it("leaves a page as it came when the word for its top is none of the four", () => {
    const reply = JSON.stringify({ pages: [{ top: "sideways" }, { top: 3 }, {}, "down"] });
    expect(parseTurns(reply, 4)?.map((page) => page.turn)).toEqual([0, 0, 0, 0]);
  });

  it("returns null when the reply does not cover every page or is not the object asked for", () => {
    expect(parseTurns('{"pages":[{"top":"up"}]}', 2)).toBeNull();
    expect(parseTurns('{"pages":"up"}', 1)).toBeNull();
    expect(parseTurns("They all look upright.", 1)).toBeNull();
    expect(parseTurns('{"pages":[', 1)).toBeNull();
  });
});

describe("telling the outline of a sheet from anything else", () => {
  it("takes four corners in order, a little outside the picture included", () => {
    const lopsided = [
      [6.3, 2.4],
      [97, 4.9],
      [103.1, 98.1],
      [-2.5, 88.6],
    ];
    expect(readCorners(lopsided)).toEqual(lopsided);
    expect(readCorners(whole)).toEqual(whole);
  });

  it("refuses what is not four points with numbers", () => {
    expect(readCorners(undefined)).toBeNull();
    expect(readCorners(whole.slice(0, 3))).toBeNull();
    expect(readCorners([[0, 0], [100, 0], [100, 100], [0]])).toBeNull();
    expect(
      readCorners([
        [0, 0],
        [100, 0],
        [100, 100],
        ["0", 100],
      ]),
    ).toBeNull();
    expect(
      readCorners([
        [0, 0],
        [100, 0],
        [100, Number.NaN],
        [0, 100],
      ]),
    ).toBeNull();
  });

  it("refuses a point far outside the picture", () => {
    expect(
      readCorners([
        [0, 0],
        [160, 0],
        [100, 100],
        [0, 100],
      ]),
    ).toBeNull();
  });

  it("refuses corners in the wrong order, a shape that folds over itself, and one that bulges inward", () => {
    // Going the other way round.
    expect(
      readCorners([
        [0, 0],
        [0, 100],
        [100, 100],
        [100, 0],
      ]),
    ).toBeNull();
    // Two corners swapped: the outline crosses itself.
    expect(
      readCorners([
        [0, 0],
        [100, 0],
        [0, 100],
        [100, 100],
      ]),
    ).toBeNull();
    // One corner pushed into the middle.
    expect(
      readCorners([
        [0, 0],
        [100, 0],
        [40, 40],
        [0, 100],
      ]),
    ).toBeNull();
  });

  it("refuses something too small or too thin to be the sheet", () => {
    expect(
      readCorners([
        [40, 40],
        [70, 40],
        [70, 70],
        [40, 70],
      ]),
    ).toBeNull();
    expect(
      readCorners([
        [0, 0],
        [100, 0],
        [100, 12],
        [0, 12],
      ]),
    ).toBeNull();
  });
});
