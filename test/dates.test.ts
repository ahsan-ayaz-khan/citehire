import { describe, expect, it } from "vitest";
import { computeTenure, parseDatePart } from "../src/scoring/dates.js";

describe("tenure examples from the Scoring Rules", () => {
  it("April 2026 – November 2026 = 7 months", () => {
    expect(computeTenure("April 2026", "November 2026").months).toBe(7);
  });
  it("January 2024 – January 2025 = 12 months, and exactly 12 qualifies", () => {
    const t = computeTenure("January 2024", "January 2025");
    expect(t.months).toBe(12);
    expect(t.status).toBe("qualifies");
  });
  it("March 2021 – Present = 69 months (evaluation date December 2026)", () => {
    expect(computeTenure("March 2021", "Present").months).toBe(69);
  });
  it("11 months is excluded by tenure", () => {
    const t = computeTenure("Feb 2025", "Jan 2026");
    expect(t.months).toBe(11);
    expect(t.status).toBe("excluded by tenure");
  });
});

describe("date formats", () => {
  it.each([
    ["September 2025", 2025, 9],
    ["Sept. 2025", 2025, 9],
    ["Sep 2025", 2025, 9],
    ["09/2025", 2025, 9],
    ["9/2025", 2025, 9],
    ["2025-09", 2025, 9],
    ["09/15/2025", 2025, 9],
    ["September 15, 2025", 2025, 9],
    ["Sep '25", 2025, 9],
  ])("%s", (raw, y, m) => {
    const r = parseDatePart(raw);
    expect(r).not.toBe("present");
    expect(r && r !== "present" && r.earliest).toEqual({ year: y, month: m });
  });

  it.each(["Present", "Current", "now", "Ongoing"])("%s means ongoing", (raw) => {
    expect(parseDatePart(raw)).toBe("present");
  });

  it("1/2026 – 6/2026 = 5 months", () => {
    expect(computeTenure("1/2026", "6/2026").months).toBe(5);
  });

  it("accepts a combined range in one field", () => {
    expect(computeTenure("January 2020 – March 2022", "").months).toBe(26);
  });

  it("ongoing jobs never run past the evaluation date", () => {
    expect(computeTenure("December 2025", "Present").months).toBe(12);
  });

  it("unparseable dates give unknown tenure, not zero", () => {
    const t = computeTenure("a while ago", "Present");
    expect(t.status).toBe("unknown");
    expect(t.months).toBeNull();
  });
});

describe("year-only dates", () => {
  it("2018 – 2021 qualifies either way (at least 25 months)", () => {
    const t = computeTenure("2018", "2021");
    expect(t.status).toBe("qualifies");
    expect(t.minMonths).toBe(25);
  });
  it("2025 – 2026 is uncertain (1 to 23 months)", () => {
    const t = computeTenure("2025", "2026");
    expect(t.status).toBe("uncertain");
    expect([t.minMonths, t.maxMonths]).toEqual([1, 23]);
  });
  it("2026 – 2026 is excluded (at most 11 months)", () => {
    expect(computeTenure("2026", "2026").status).toBe("excluded by tenure");
  });
});
