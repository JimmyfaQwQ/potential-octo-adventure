import { describe, expect, it } from "vitest";
import { agoOf, dateOf, dayOf } from "../src/when";

// Monday 14 December 2026, in the afternoon, by this machine's clock.
const now = new Date(2026, 11, 14, 15, 0);
const daysAgo = (days: number, hour = 10) => new Date(2026, 11, 14 - days, hour, 0).getTime();

describe("the day something happened", () => {
  it("is not named when it was today, even late last night's side of midnight", () => {
    expect(dayOf(daysAgo(0, 0), now)).toBeNull();
    expect(dayOf(daysAgo(1, 23), now)).toBe("Sunday");
  });

  it("is the weekday for six days, then the date", () => {
    expect(dayOf(daysAgo(3), now)).toBe("Friday");
    expect(dayOf(daysAgo(6), now)).toBe("Tuesday");
    // A week ago was a Monday too, so "Monday" would point at today.
    expect(dayOf(daysAgo(7), now)).toBe("7 December");
  });

  it("carries the year when that is not this year", () => {
    expect(dateOf(new Date(2025, 11, 30).getTime(), now)).toBe("30 December 2025");
  });
});

describe("how long ago, for the desk's Earlier", () => {
  it("goes from the weekday to last week to a number of weeks in words", () => {
    expect(agoOf(daysAgo(0), now)).toBeNull();
    expect(agoOf(daysAgo(2), now)).toBe("Saturday");
    expect(agoOf(daysAgo(7), now)).toBe("last week");
    expect(agoOf(daysAgo(13), now)).toBe("last week");
    expect(agoOf(daysAgo(14), now)).toBe("two weeks ago");
    expect(agoOf(daysAgo(22), now)).toBe("three weeks ago");
    expect(agoOf(daysAgo(62), now)).toBe("eight weeks ago");
  });

  it("gives the date once the weeks are too many to count at a glance", () => {
    expect(agoOf(daysAgo(63), now)).toBe("12 October");
  });
});
