import { describe, expect, it } from "vitest";
import { fitWithin } from "@/lib/images";
import { config } from "@/lib/config";

describe("fitWithin (image downscale math, PRD §7 ≤768px)", () => {
  it("leaves images already within the limit untouched", () => {
    expect(fitWithin(640, 480, 768)).toEqual({ width: 640, height: 480 });
    expect(fitWithin(768, 768, 768)).toEqual({ width: 768, height: 768 });
  });

  it("scales landscape images by the longest edge", () => {
    expect(fitWithin(4032, 3024, 768)).toEqual({ width: 768, height: 576 });
  });

  it("scales portrait images by the longest edge", () => {
    expect(fitWithin(3024, 4032, 768)).toEqual({ width: 576, height: 768 });
  });

  it("never returns a zero dimension for extreme aspect ratios", () => {
    const { width, height } = fitWithin(10000, 1, 768);
    expect(width).toBe(768);
    expect(height).toBeGreaterThanOrEqual(1);
  });

  it("uses the PRD's 768px ceiling in config", () => {
    expect(config.images.maxDimensionPx).toBe(768);
  });
});
