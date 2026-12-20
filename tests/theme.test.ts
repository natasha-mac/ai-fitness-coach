import { describe, expect, it } from "vitest";
import { isNightIstHour, shouldUseDark } from "@/lib/theme";

describe("isNightIstHour (light 08:00–21:00 IST, dark otherwise)", () => {
  it("is dark before 8am", () => {
    expect(isNightIstHour(0)).toBe(true);
    expect(isNightIstHour(7)).toBe(true);
  });

  it("flips to light exactly at 8am", () => {
    expect(isNightIstHour(8)).toBe(false);
  });

  it("stays light through the day and up to 20:xx", () => {
    expect(isNightIstHour(12)).toBe(false);
    expect(isNightIstHour(20)).toBe(false);
  });

  it("flips to dark exactly at 9pm", () => {
    expect(isNightIstHour(21)).toBe(true);
    expect(isNightIstHour(23)).toBe(true);
  });
});

describe("shouldUseDark uses IST regardless of the input Date's zone", () => {
  it("14:00 UTC = 19:30 IST → light", () => {
    // 2026-07-22T14:00:00Z is 19:30 IST.
    expect(shouldUseDark(new Date("2026-07-22T14:00:00Z"))).toBe(false);
  });

  it("16:00 UTC = 21:30 IST → dark", () => {
    expect(shouldUseDark(new Date("2026-07-22T16:00:00Z"))).toBe(true);
  });

  it("01:00 UTC = 06:30 IST → dark", () => {
    expect(shouldUseDark(new Date("2026-07-22T01:00:00Z"))).toBe(true);
  });

  it("03:00 UTC = 08:30 IST → light", () => {
    expect(shouldUseDark(new Date("2026-07-22T03:00:00Z"))).toBe(false);
  });
});
