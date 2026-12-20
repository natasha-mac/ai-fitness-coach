"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export default function CycleToggle({
  initialEnabled,
}: {
  initialEnabled: boolean;
}) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initialEnabled);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    const next = !enabled;
    setEnabled(next);
    setBusy(true);
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase
        .from("profiles")
        .update({ cycle_tracking: next })
        .eq("user_id", user.id);
    }
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="rounded-2xl bg-card p-5 shadow-sm">
      <button
        onClick={toggle}
        disabled={busy}
        className="flex w-full items-center justify-between text-left"
      >
        <span>
          <span className="font-medium">Cycle tracking</span>
          <span className="block text-xs text-muted">
            Log your period and get cycle-aware training &amp; meal tweaks
          </span>
        </span>
        <span
          className={`relative h-6 w-11 shrink-0 rounded-full transition ${
            enabled ? "bg-brand" : "bg-line"
          }`}
        >
          <span
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${
              enabled ? "left-[22px]" : "left-0.5"
            }`}
          />
        </span>
      </button>
      <p className="mt-3 text-xs text-muted">
        Wellness guidance only — not medical or contraceptive advice.
        Predictions are estimates and improve as you log more cycles.
      </p>
    </div>
  );
}
