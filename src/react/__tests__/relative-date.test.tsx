import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RelativeDate } from "../RelativeDate.js";
import { formatRelativeDate } from "../utils.js";

const now = new Date(2026, 11, 26, 12).getTime();
const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

describe("formatRelativeDate", () => {
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    [-3 * day, "December 29th"],
    [-2 * hour, "December 26th"],
    [-minute - 1, "December 26th"],
    [-minute, "Just now"],
    [-30_000, "Just now"],
    [0, "Just now"],
    [44_000, "Just now"],
    [45_000, "Just now"],
    [minute - 1, "Just now"],
    [minute, "1 minute ago"],
    [2 * minute, "2 minutes ago"],
    [hour - 1, "59 minutes ago"],
    [hour, "1 hour ago"],
    [2 * hour, "2 hours ago"],
    [day - 1, "23 hours ago"],
    [day, "Yesterday"],
    [2 * day - 1, "Yesterday"],
    [2 * day, "2 days ago"],
    [3 * day, "3 days ago"],
    [4 * day, "4 days ago"],
    [5 * day, "5 days ago"],
    [7 * day - 1, "6 days ago"],
    [7 * day, "December 19th"],
  ])("formats an elapsed %i ms as %s", (elapsed, label) => {
    expect(formatRelativeDate(new Date(now - elapsed).toISOString())).toBe(label);
  });

  it.each([
    [1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"],
    [11, "11th"], [12, "12th"], [13, "13th"],
    [21, "21st"], [22, "22nd"], [23, "23rd"], [31, "31st"],
  ])("formats the ordinal for day %i", (date, ordinal) => {
    const iso = new Date(2026, 0, date, 12).toISOString();
    expect(formatRelativeDate(iso)).toBe(`January ${ordinal}`);
  });

  it("includes the local year for past and future dates in other years", () => {
    expect(formatRelativeDate(new Date(2025, 11, 12))).toBe("December 12th, 2025");
    expect(formatRelativeDate(new Date(2027, 0, 1))).toBe("January 1st, 2027");
  });

  it.each([undefined, null, "", "invalid"])("omits invalid input %s", (iso) => {
    expect(formatRelativeDate(iso)).toBe("");
    const { container } = render(<RelativeDate iso={iso} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("keeps the original timestamp and a full local tooltip on the time element", () => {
    const date = new Date(2026, 11, 24, 10, 23, 45);
    const iso = date.toISOString();
    render(<RelativeDate iso={iso} />);
    const time = screen.getByText("2 days ago");
    expect(time.tagName).toBe("TIME");
    expect(time).toHaveAttribute("datetime", iso);
    expect(time.title).toMatch(/December 24, 2026.*10:23:45.*AM .+/);
  });
});
