"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type Msg = { id: string; role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "I'm travelling next week — how should I adjust?",
  "Why is my protein target so high?",
  "I've hit a plateau, what now?",
  "Quick high-protein veg snack ideas?",
];

export default function ChatView({ initialMessages }: { initialMessages: Msg[] }) {
  const [messages, setMessages] = useState<Msg[]>(initialMessages);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const msg = text.trim();
    if (!msg || busy) return;
    setError(null);
    setInput("");
    setMessages((m) => [
      ...m,
      { id: `tmp-${m.length}`, role: "user", content: msg },
    ]);
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg }),
      });
      if (!res.ok) {
        const { error: code } = await res.json().catch(() => ({ error: "" }));
        setError(
          code === "cap"
            ? "Daily AI limit reached — let's chat again tomorrow."
            : "Couldn't reach your coach just now. Try again in a moment."
        );
        setBusy(false);
        return;
      }
      const { reply } = await res.json();
      setMessages((m) => [
        ...m,
        { id: `a-${m.length}`, role: "assistant", content: reply },
      ]);
    } catch {
      setError("Network hiccup — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/today" className="p-1 text-muted" aria-label="Back">
          ‹
        </Link>
        <h1 className="text-2xl font-semibold">Ask your coach</h1>
      </div>

      <div className="flex flex-1 flex-col gap-3">
        {messages.length === 0 && (
          <div className="rounded-2xl bg-card p-5 shadow-sm">
            <p className="text-sm">
              Hi! I&apos;m your coach. Ask me anything — motivation, swaps,
              travel weeks, or how your plan works. I&apos;m not a doctor, so
              for anything medical please see a professional.
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-xl border border-line px-3 py-2 text-left text-sm text-muted active:bg-brand-soft"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
              m.role === "user"
                ? "self-end bg-brand text-white"
                : "self-start whitespace-pre-wrap bg-card shadow-sm"
            }`}
          >
            {m.content}
          </div>
        ))}

        {busy && (
          <div className="self-start rounded-2xl bg-card px-4 py-3 shadow-sm">
            <span className="flex gap-1">
              <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.3s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-muted [animation-delay:-0.15s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-muted" />
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}

      <div className="sticky bottom-20 flex gap-2 bg-background pb-2">
        <input
          className="min-h-12 w-full min-w-0 rounded-xl border border-line bg-card px-3"
          placeholder="Type a message…"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send(input)}
        />
        <button
          onClick={() => send(input)}
          disabled={busy || !input.trim()}
          className="btn-3d min-h-12 shrink-0 rounded-xl bg-brand px-5 font-bold text-white disabled:opacity-50"
        >
          Send
        </button>
      </div>
    </div>
  );
}
