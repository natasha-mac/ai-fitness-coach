import { describe, expect, it } from "vitest";
import { buildPhotoPath } from "@/lib/photos";

describe("buildPhotoPath (storage RLS keys on the first path segment)", () => {
  const userId = "11111111-2222-3333-4444-555555555555";

  it("starts with the owner's user id", () => {
    expect(buildPhotoPath(userId, "meal").startsWith(`${userId}/`)).toBe(true);
  });

  it("groups by photo kind", () => {
    expect(buildPhotoPath(userId, "calibration")).toContain("/calibration/");
    expect(buildPhotoPath(userId, "body_front")).toContain("/body_front/");
  });

  it("produces a jpg path with no characters that break signed URLs", () => {
    const path = buildPhotoPath(userId, "meal", new Date("2026-06-10T18:30:00Z"));
    expect(path.endsWith(".jpg")).toBe(true);
    expect(path).not.toContain(":");
    expect(path).toMatch(/^[\w\-/]+\.jpg$/);
  });

  it("generates unique paths for rapid consecutive uploads", () => {
    const now = new Date();
    const a = buildPhotoPath(userId, "meal", now);
    const b = buildPhotoPath(userId, "meal", now);
    expect(a).not.toBe(b);
  });
});
