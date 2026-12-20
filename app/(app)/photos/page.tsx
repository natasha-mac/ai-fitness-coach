"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { config } from "@/lib/config";
import { downscaleImage } from "@/lib/images";
import { buildPhotoPath, PHOTOS_BUCKET } from "@/lib/photos";

type PhotoItem = {
  id: string;
  storage_path: string;
  kind: string;
  taken_at: string;
  url: string | null;
};

type GalleryState = { photos: PhotoItem[]; loadError: string | null };

async function fetchGallery(): Promise<GalleryState> {
  const supabase = createClient();
  const { data: rows, error } = await supabase
    .from("photos")
    .select("id, storage_path, kind, taken_at")
    .is("archived_at", null)
    .order("taken_at", { ascending: false });

  if (error || !rows) {
    return {
      photos: [],
      loadError: "Couldn't load your photos. Try again in a moment.",
    };
  }

  let urlByPath = new Map<string, string>();
  if (rows.length > 0) {
    const { data: signed } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .createSignedUrls(
        rows.map((r) => r.storage_path),
        60 * 60
      );
    urlByPath = new Map(
      (signed ?? []).flatMap((s): [string, string][] =>
        s.path && s.signedUrl ? [[s.path, s.signedUrl]] : []
      )
    );
  }

  return {
    photos: rows.map((r) => ({
      ...r,
      url: urlByPath.get(r.storage_path) ?? null,
    })),
    loadError: null,
  };
}

export default function PhotosPage() {
  const [gallery, setGallery] = useState<GalleryState | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    fetchGallery().then(setGallery);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loading = gallery === null;
  const photos = gallery?.photos ?? [];

  async function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }

    setError(null);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setError("You're signed out — please sign in again.");
      return;
    }

    try {
      setStatus("Shrinking photo…");
      const blob = await downscaleImage(
        file,
        config.images.maxDimensionPx,
        config.images.jpegQuality
      );

      setStatus("Uploading to your private space…");
      const path = buildPhotoPath(user.id, "other");
      const { error: uploadError } = await supabase.storage
        .from(PHOTOS_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg" });
      if (uploadError) {
        throw uploadError;
      }

      const { error: insertError } = await supabase.from("photos").insert({
        user_id: user.id,
        kind: "other",
        storage_path: path,
        meta: { bytes: blob.size, original_bytes: file.size },
      });
      if (insertError) {
        // Don't leave an orphaned file behind.
        await supabase.storage.from(PHOTOS_BUCKET).remove([path]);
        throw insertError;
      }

      setStatus(null);
      load();
    } catch {
      setStatus(null);
      setError(
        "Upload didn't go through. Your photo is still on your phone — try again in a moment."
      );
    }
  }

  async function onDelete(photo: PhotoItem) {
    if (!confirm("Delete this photo? This can't be undone.")) {
      return;
    }
    const supabase = createClient();
    await supabase.storage.from(PHOTOS_BUCKET).remove([photo.storage_path]);
    await supabase.from("photos").delete().eq("id", photo.id);
    load();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/settings" className="p-1 text-muted" aria-label="Back">
          ‹
        </Link>
        <h1 className="text-2xl font-semibold">My photos</h1>
      </div>

      <p className="text-sm text-muted">
        Photos are shrunk on your phone before upload and stored in your
        private space — nobody else can ever see them.
      </p>

      <button
        onClick={() => inputRef.current?.click()}
        disabled={status !== null}
        className="min-h-14 rounded-2xl bg-brand font-medium text-white shadow-sm transition active:scale-[0.98] disabled:opacity-70"
      >
        {status ?? "Take or choose a photo"}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onPick}
      />

      {(error ?? gallery?.loadError) && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error ?? gallery?.loadError}
        </p>
      )}

      {loading ? (
        <p className="text-center text-sm text-muted">Loading…</p>
      ) : photos.length === 0 ? (
        <p className="text-center text-sm text-muted">
          No photos yet — take your first one!
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          {photos.map((photo) => (
            <div
              key={photo.id}
              className="overflow-hidden rounded-2xl bg-card shadow-sm"
            >
              {photo.url ? (
                // Signed URLs are short-lived and per-user; next/image adds nothing here.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={photo.url}
                  alt={`Photo from ${new Date(photo.taken_at).toLocaleDateString()}`}
                  className="aspect-square w-full object-cover"
                />
              ) : (
                <div className="flex aspect-square items-center justify-center text-sm text-muted">
                  Couldn&apos;t load
                </div>
              )}
              <div className="flex items-center justify-between px-3 py-2 text-xs text-muted">
                <span>{new Date(photo.taken_at).toLocaleDateString()}</span>
                <button
                  onClick={() => onDelete(photo)}
                  className="p-1 font-medium text-red-600 dark:text-red-400"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
