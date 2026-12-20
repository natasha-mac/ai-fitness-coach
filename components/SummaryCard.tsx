"use client";

import { useEffect, useState } from "react";
import type { PeriodSummaryT } from "@/lib/ai/schemas";

type State =
  | { phase: "loading" }
  | { phase: "ready"; summary: PeriodSummaryT }
  | { phase: "empty" }
  | { phase: "error"; message: string };

export default function SummaryCard({ period }: { period: "week" | "month" }) {
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/summary", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ period }),
        });
        if (cancelled) return;
        if (res.ok) {
          const { summary } = await res.json();
          setState({ phase: "ready", summary });
        } else {
          const { error } = await res.json().catch(() => ({ error: "" }));
          if (error === "no_data") {
            setState({ phase: "empty" });
          } else if (error === "cap") {
            setState({
              phase: "error",
              message: "Daily AI limit reached — your summary will be ready tomorrow.",
            });
          } else {
            setState({
              phase: "error",
              message: "Couldn't write your summary just now. Try again later.",
            });
          }
        }
      } catch {
        if (!cancelled)
          setState({ phase: "error", message: "Couldn't load your summary." });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [period]);

  if (state.phase === "empty") {
    return (
      <div className="rounded-2xl bg-card p-5 shadow-sm">
        <p className="text-sm text-muted">
          Keep logging — your {period}ly coach summary appears once there&apos;s
          enough to go on.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl bg-brand-soft p-5">
      {state.phase === "loading" ? (
        <div className="flex items-center gap-3">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
          <p className="text-sm text-muted">Your coach is reviewing your {period}…</p>
        </div>
      ) : state.phase === "error" ? (
        <p className="text-sm text-muted">{state.message}</p>
      ) : (
        <>
          <p className="font-medium">{state.summary.headline}</p>
          <p className="mt-2 text-sm leading-relaxed">{state.summary.summary}</p>
          <ul className="mt-3 flex flex-col gap-1.5">
            {state.summary.recommendations.map((rec, i) => (
              <li key={i} className="flex gap-2 text-sm">
                <span aria-hidden="true">→</span>
                <span>{rec}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
