"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function DataControls() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function deleteAccount() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/data/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: "DELETE" }),
      });
      if (!res.ok) throw new Error();
      router.push("/login");
      router.refresh();
    } catch {
      setBusy(false);
      setError("Couldn't delete your account — please try again.");
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl bg-card shadow-sm">
      <a
        href="/api/data/export"
        className="flex min-h-14 items-center justify-between border-b border-line p-5 active:bg-brand-soft"
      >
        <span>
          <span className="font-medium">Export my data</span>
          <span className="block text-xs text-muted">
            Everything as a JSON file, with photo download links
          </span>
        </span>
        <span className="text-muted" aria-hidden="true">↓</span>
      </a>

      {!confirming ? (
        <button
          onClick={() => setConfirming(true)}
          className="flex w-full min-h-14 items-center justify-between p-5 text-left active:bg-red-50 dark:active:bg-red-950"
        >
          <span>
            <span className="font-medium text-red-600 dark:text-red-400">
              Delete my account
            </span>
            <span className="block text-xs text-muted">
              Permanently erases all data and photos
            </span>
          </span>
          <span className="text-muted" aria-hidden="true">›</span>
        </button>
      ) : (
        <div className="p-5">
          <p className="font-medium text-red-600 dark:text-red-400">
            This can&apos;t be undone
          </p>
          <p className="mt-1 text-sm text-muted">
            Every plan, log, summary and photo will be permanently deleted, and
            you&apos;ll start fresh if you sign in again. Type{" "}
            <span className="font-medium">DELETE</span> to confirm.
          </p>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="DELETE"
            className="mt-3 min-h-12 w-full rounded-xl border border-line bg-card px-3"
          />
          {error && (
            <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                setConfirming(false);
                setTyped("");
                setError(null);
              }}
              className="min-h-12 flex-1 rounded-xl border border-line bg-card font-medium"
            >
              Cancel
            </button>
            <button
              onClick={deleteAccount}
              disabled={typed !== "DELETE" || busy}
              className="min-h-12 flex-1 rounded-xl bg-red-600 font-medium text-white disabled:opacity-40"
            >
              {busy ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
