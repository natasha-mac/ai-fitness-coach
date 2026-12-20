"use client";

import Link from "next/link";
import { useState } from "react";
import type { GroceryListT } from "@/lib/ai/schemas";

export default function GroceryView() {
  const [list, setList] = useState<GroceryListT | null>(null);
  const [days, setDays] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/grocery", { method: "POST" });
      if (!res.ok) {
        const { error: code } = await res.json().catch(() => ({ error: "" }));
        setError(
          code === "no_plans"
            ? "No upcoming plans yet — finish onboarding so I have a week of meals to shop for."
            : code === "cap"
              ? "Daily AI limit reached — try again tomorrow."
              : "Couldn't build the list just now. Try again in a moment."
        );
        setBusy(false);
        return;
      }
      const data = await res.json();
      setList(data.list);
      setDays(data.days);
      setChecked({});
    } catch {
      setError("Network hiccup — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/today" className="p-1 text-muted" aria-label="Back">
          ‹
        </Link>
        <h1 className="text-2xl font-semibold">Grocery list</h1>
      </div>

      {!list && (
        <div className="rounded-2xl bg-card p-5 shadow-sm">
          <p className="text-sm text-muted">
            I&apos;ll turn the dishes in your upcoming meal plan into a single,
            categorised shopping list — quantities included.
          </p>
          <button
            onClick={generate}
            disabled={busy}
            className="btn-3d mt-4 min-h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-60"
          >
            {busy ? "Building your list…" : "Generate this week's list 🛒"}
          </button>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      {list && (
        <>
          <p className="text-sm text-muted">
            From the next {days} day{days === 1 ? "" : "s"} of meals. Tap items
            as you shop.
          </p>
          {list.categories.map((cat) => (
            <div key={cat.name} className="rounded-2xl bg-card p-4 shadow-sm">
              <p className="mb-2 font-medium">{cat.name}</p>
              <ul className="flex flex-col">
                {cat.items.map((it) => {
                  const key = `${cat.name}:${it.item}`;
                  const on = checked[key];
                  return (
                    <li key={key}>
                      <button
                        onClick={() => setChecked((c) => ({ ...c, [key]: !on }))}
                        className="flex w-full items-center gap-3 border-b border-line py-2 text-left text-sm last:border-0"
                      >
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs ${
                            on ? "border-brand bg-brand text-white" : "border-line"
                          }`}
                        >
                          {on ? "✓" : ""}
                        </span>
                        <span className={on ? "text-muted line-through" : ""}>
                          {it.item}
                        </span>
                        <span className="ml-auto text-xs text-muted">{it.quantity}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <button
            onClick={generate}
            disabled={busy}
            className="min-h-12 rounded-xl border border-line bg-card font-medium disabled:opacity-60"
          >
            {busy ? "…" : "Rebuild list"}
          </button>
        </>
      )}
    </div>
  );
}
