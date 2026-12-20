import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { PHOTOS_BUCKET } from "@/lib/photos";

/**
 * Exports all of the user's data as one JSON file (FR-9.2). Photos are
 * included as signed URLs (valid 7 days) so they can be saved too.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const tables = [
    "profiles",
    "measurements",
    "daily_plans",
    "logs",
    "summaries",
    "user_state",
    "ai_usage",
    "reminder_prefs",
    "chat_messages",
  ] as const;

  const data: Record<string, unknown> = {
    exported_at: new Date().toISOString(),
    account: { id: user.id, email: user.email },
  };
  for (const table of tables) {
    const { data: rows } = await supabase.from(table).select("*");
    data[table] = rows ?? [];
  }

  const { data: photos } = await supabase
    .from("photos")
    .select("id, kind, storage_path, taken_at")
    .order("taken_at");
  if (photos?.length) {
    const { data: signed } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .createSignedUrls(
        photos.map((p) => p.storage_path),
        60 * 60 * 24 * 7
      );
    const urlByPath = new Map(
      (signed ?? []).flatMap((s): [string, string][] =>
        s.path && s.signedUrl ? [[s.path, s.signedUrl]] : []
      )
    );
    data.photos = photos.map((p) => ({
      ...p,
      download_url: urlByPath.get(p.storage_path) ?? null,
    }));
  } else {
    data.photos = [];
  }

  return new NextResponse(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="coach-export-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}
