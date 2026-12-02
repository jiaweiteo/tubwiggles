import { describe, expect, it } from "vitest";
import {
  formatDistance,
  formatElevation,
  formatPace,
  paceSecondsToString,
  parsePaceInput,
} from "../units";

describe("units conversion & parsing", () => {
  it("formats distance in km and mi", () => {
    expect(formatDistance(10, "km")).toBe("10.0 km");
    expect(formatDistance(10, "mi")).toBe("6.2 mi");
  });

  it("formats pace in min/km and min/mi", () => {
    expect(formatPace(330, "km")).toBe("5:30 /km");
    expect(formatPace(330, "mi")).toBe("8:51 /mi");
    expect(paceSecondsToString(305)).toBe("5:05");
  });

  it("formats elevation in meters and feet", () => {
    expect(formatElevation(100, "km")).toBe("+100 m");
    expect(formatElevation(100, "mi")).toBe("+328 ft");
  });

  it("parses valid pace inputs and rejects out-of-range or malformed strings", () => {
    expect(parsePaceInput("5:30", "km")).toBe(330);
    expect(parsePaceInput("5:30", "mi")).toBe(205);
    expect(parsePaceInput("5:75", "km")).toBeNull();
    expect(parsePaceInput("", "km")).toBeNull();
    expect(parsePaceInput("0:30", "km")).toBeNull();
    expect(parsePaceInput("25:00", "km")).toBeNull();
    expect(parsePaceInput("abc", "km")).toBeNull();
  });
});
