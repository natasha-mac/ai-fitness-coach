"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

type RecState = "idle" | "recording" | "done" | "denied" | "unsupported";

const CANDIDATE_TYPES = [
  "audio/mp4",
  "audio/webm;codecs=opus",
  "audio/webm",
];

export default function VoiceTestPage() {
  const [state, setState] = useState<RecState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<{
    url: string;
    mime: string;
    bytes: number;
  } | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      if (result) URL.revokeObjectURL(result.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    if (typeof MediaRecorder === "undefined") {
      setState("unsupported");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState("denied");
      return;
    }

    const mimeType = CANDIDATE_TYPES.find((t) =>
      MediaRecorder.isTypeSupported(t)
    );
    const recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType } : undefined
    );
    chunksRef.current = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunksRef.current, {
        type: recorder.mimeType || "audio/mp4",
      });
      if (result) URL.revokeObjectURL(result.url);
      setResult({
        url: URL.createObjectURL(blob),
        mime: blob.type,
        bytes: blob.size,
      });
      setState("done");
    };

    recorderRef.current = recorder;
    recorder.start();
    setSeconds(0);
    setState("recording");
    timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
  }

  function stop() {
    if (timerRef.current) clearInterval(timerRef.current);
    recorderRef.current?.stop();
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link href="/settings" className="p-1 text-muted" aria-label="Back">
          ‹
        </Link>
        <h1 className="text-2xl font-semibold">Voice test</h1>
      </div>

      <p className="text-sm text-muted">
        This checks that your phone can record audio for voice logging (coming
        in milestone 4). Nothing is uploaded — it stays on your phone.
      </p>

      {state === "recording" ? (
        <button
          onClick={stop}
          className="min-h-14 animate-pulse rounded-2xl bg-red-600 font-medium text-white"
        >
          Recording… {seconds}s — tap to stop
        </button>
      ) : (
        <button
          onClick={start}
          className="min-h-14 rounded-2xl bg-brand font-medium text-white shadow-sm transition active:scale-[0.98]"
        >
          {state === "done" ? "Record again" : "Start recording"}
        </button>
      )}

      {state === "denied" && (
        <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">Microphone permission was blocked.</p>
          <p className="mt-1">
            That&apos;s okay — voice will always have a typed fallback. To
            enable it: iPhone Settings → your browser → Microphone.
          </p>
        </div>
      )}

      {state === "unsupported" && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          This browser can&apos;t record audio. Voice logging will fall back to
          typing here.
        </p>
      )}

      {result && state === "done" && (
        <div className="flex flex-col gap-3 rounded-2xl bg-card p-5 shadow-sm">
          <p className="font-medium">It works! Play it back:</p>
          <audio controls src={result.url} className="w-full" />
          <p className="text-xs text-muted">
            Format: {result.mime || "unknown"} ·{" "}
            {(result.bytes / 1024).toFixed(0)} KB
            {result.mime.includes("mp4") || result.mime.includes("webm")
              ? " — ✓ a format the AI can understand directly"
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}
