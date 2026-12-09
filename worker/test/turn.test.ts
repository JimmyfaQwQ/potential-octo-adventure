import { describe, expect, it } from "vitest";
import instructions from "../../companion/turning.md?raw";
import { parseTurns, TURN_OPENING, turnRequest } from "../src/app/turn";

describe("what the model is sent to say which way up pages are", () => {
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

describe("reading which way up pages are", () => {
  it("reads the example in the instruction file", () => {
    const example = instructions.split("\n").find((line) => line.startsWith('{"tops":['));
    expect(example).toBeDefined();
    expect(parseTurns(example as string, 4)).toEqual([0, 90, 0, 180]);
  });

  it("gives how far each page was turned clockwise", () => {
    expect(parseTurns('{"tops":["up","right","down","left"]}', 4)).toEqual([0, 90, 180, 270]);
    expect(parseTurns('```json\n{"tops":[" Left ","UP"]}\n```', 2)).toEqual([270, 0]);
  });

  it("leaves a page as it came when the word is none of the four", () => {
    expect(parseTurns('{"tops":["sideways",3,"down"]}', 3)).toEqual([0, 0, 180]);
  });

  it("returns null when the reply does not cover every page or is not the object asked for", () => {
    expect(parseTurns('{"tops":["up"]}', 2)).toBeNull();
    expect(parseTurns('{"tops":"up"}', 1)).toBeNull();
    expect(parseTurns("They all look upright.", 1)).toBeNull();
    expect(parseTurns('{"tops":[', 1)).toBeNull();
  });
});
