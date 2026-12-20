import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PHOTOS_BUCKET } from "@/lib/photos";

/**
 * Hard-deletes the account and ALL data, including photo files (FR-9.2 /
 * acceptance #9). Deleting the auth user cascades every table via FK.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { confirm } = await request.json().catch(() => ({}));
  if (confirm !== "DELETE") {
    return NextResponse.json({ error: "not_confirmed" }, { status: 400 });
  }

  const admin = createAdminClient();

  // 1. Remove all photo files under the user's folder (storage has no cascade).
  const { data: photos } = await admin
    .from("photos")
    .select("storage_path")
    .eq("user_id", user.id);
  if (photos?.length) {
    await admin.storage
      .from(PHOTOS_BUCKET)
      .remove(photos.map((p) => p.storage_path));
  }

  // 2. Delete the auth user — FK cascades wipe every table keyed on user_id.
  const { error } = await admin.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("[data/delete]", error);
    return NextResponse.json({ error: "delete_failed" }, { status: 500 });
  }

  await supabase.auth.signOut();
  return NextResponse.json({ ok: true });
}
