export type PhotoKind =
  | "body_front"
  | "body_side"
  | "body_back"
  | "calibration"
  | "meal"
  | "other";

export const PHOTOS_BUCKET = "photos";

/**
 * Storage paths must start with the owner's user id — the storage RLS
 * policies key on the first path segment.
 */
export function buildPhotoPath(
  userId: string,
  kind: PhotoKind,
  now: Date = new Date()
): string {
  const stamp = now.toISOString().replace(/[:.]/g, "-");
  const rand = Math.random().toString(36).slice(2, 8);
  return `${userId}/${kind}/${stamp}-${rand}.jpg`;
}
