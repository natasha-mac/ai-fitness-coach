"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { applyVoiceAction } from "@/lib/applyVoiceAction";
import type { VoiceActionT } from "@/lib/ai/schemas";

type Status = "idle" | "recording" | "thinking" | "confirm" | "answer" | "saving";

const CANDIDATE_TYPES = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"];

/** Screens with their own bottom input — the floating mic would collide. */
const HIDDEN_ON = ["/chat"];

export default function MicButton({
  userId,
  today,
}: {
  userId: string;
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<Status>("idle");
  const [action, setAction] = useState<VoiceActionT | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  // Kept alive for the whole app session so the mic is requested once, not on
  // every recording. (iOS still re-asks after the app is fully closed — an
  // Apple limitation for installed web apps that we can't override.)
  const streamRef = useRef<MediaStream | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function showError(message: string) {
    setError(message);
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = setTimeout(() => setError(null), 6000);
  }

  useEffect(() => {
    function release() {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    // Free the mic when the app is backgrounded/closed (drops the orange dot).
    function onHide() {
      if (document.visibilityState === "hidden") release();
    }
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (errorTimer.current) clearTimeout(errorTimer.current);
      release();
    };
  }, []);

  async function getStream(): Promise<MediaStream | null> {
    if (streamRef.current && streamRef.current.active) {
      return streamRef.current;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      return stream;
    } catch {
      return null;
    }
  }

  async function startRecording() {
    if (status !== "idle") return;
    if (typeof MediaRecorder === "undefined") {
      showError("This browser can't record audio — type your log instead.");
      return;
    }
    setError(null);
    const stream = await getStream();
    if (!stream) {
      showError("Mic permission is blocked. You can always type instead.");
      return;
    }
    const mimeType = CANDIDATE_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    chunksRef.current = [];
    recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);
    recorder.onstop = () => {
      // Keep the stream alive for the next recording; just process the audio.
      void transcribe(new Blob(chunksRef.current, { type: recorder.mimeType }));
    };
    recorderRef.current = recorder;
    recorder.start();
    setStatus("recording");
  }

  function stopRecording() {
    if (status === "recording") {
      recorderRef.current?.stop();
      setStatus("thinking");
    }
  }

  async function transcribe(blob: Blob) {
    if (blob.size < 1200) {
      setStatus("idle");
      showError("Didn't catch that — hold the button while you speak.");
      return;
    }
    try {
      const fd = new FormData();
      fd.append("audio", blob, "note.m4a");
      const res = await fetch("/api/voice", { method: "POST", body: fd });
      if (!res.ok) {
        const { error: code } = await res.json().catch(() => ({ error: "" }));
        setStatus("idle");
        showError(
          code === "cap"
            ? "Daily AI limit reached — please type your log for now."
            : "Couldn't process the audio. Try again, or type it instead."
        );
        return;
      }
      const { action } = (await res.json()) as { action: VoiceActionT };
      setAction(action);
      if (action.kind === "question") {
        setStatus("answer");
      } else if (action.kind === "unclear") {
        setStatus("idle");
        showError(
          action.transcript
            ? `I heard "${action.transcript}" but wasn't sure what to log. Try again?`
            : "Didn't catch that — try again or type it."
        );
      } else {
        setStatus("confirm");
      }
    } catch {
      setStatus("idle");
      showError("Network hiccup — your audio wasn't saved. Try again.");
    }
  }

  async function confirm() {
    if (!action) return;
    setStatus("saving");
    try {
      const msg = await applyVoiceAction(action, userId, today);
      setAction(null);
      setStatus("idle");
      setToast(msg);
      setTimeout(() => setToast(null), 2500);
      router.refresh();
    } catch {
      setStatus("confirm");
      showError("Couldn't save that — try again.");
    }
  }

  function dismiss() {
    setAction(null);
    setStatus("idle");
    setError(null);
  }

  const sheetOpen = status === "confirm" || status === "answer" || status === "saving";

  // After all hooks: some screens have their own input bar where a floating
  // mic overlaps controls (e.g. chat's send button).
  if (HIDDEN_ON.some((p) => pathname.startsWith(p))) {
    return null;
  }

  return (
    <>
      {toast && (
        <div className="fixed inset-x-0 bottom-24 z-50 mx-auto w-fit max-w-[90%] rounded-full bg-brand px-5 py-2.5 text-center text-sm font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {error && !sheetOpen && (
        <div className="fixed inset-x-4 bottom-40 z-50 mx-auto flex w-fit max-w-[90%] items-start gap-3 rounded-xl bg-red-600 py-2.5 pl-4 pr-2 text-sm text-white shadow-lg">
          <span className="py-0.5">{error}</span>
          <button
            aria-label="Dismiss"
            onClick={() => {
              if (errorTimer.current) clearTimeout(errorTimer.current);
              setError(null);
            }}
            className="shrink-0 rounded-lg px-2 py-0.5 text-lg leading-none text-white/90 active:bg-white/20"
          >
            ✕
          </button>
        </div>
      )}

      {/* Hold-to-talk button, floating above the bottom nav. Ghosted at rest
          so content stays readable beneath it; solid only while in use. */}
      <button
        aria-label="Hold to speak to your coach"
        onPointerDown={(e) => {
          e.preventDefault();
          void startRecording();
        }}
        onPointerUp={stopRecording}
        onPointerLeave={stopRecording}
        disabled={status === "thinking" || sheetOpen}
        className={`fixed bottom-20 right-4 z-40 flex h-12 w-12 select-none items-center justify-center rounded-full shadow-md transition active:scale-95 ${
          status === "recording"
            ? "scale-110 animate-pulse bg-red-600 text-white"
            : status === "thinking"
              ? "bg-brand text-white"
              : "border border-brand/30 bg-brand/25 text-brand backdrop-blur-[2px] dark:text-white/90"
        }`}
        style={{ touchAction: "none", marginBottom: "env(safe-area-inset-bottom)" }}
      >
        {status === "thinking" ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
        ) : (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
        )}
      </button>

      {status === "recording" && (
        <p className="fixed bottom-36 right-4 z-40 rounded-lg bg-foreground/80 px-3 py-1 text-xs text-background">
          Listening… release to send
        </p>
      )}

      {sheetOpen && action && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/40"
          onClick={dismiss}
        >
          <div
            className="w-full rounded-t-3xl bg-card p-5 pb-8 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line" />
            {action.transcript && (
              <p className="mb-3 text-sm italic text-muted">
                &ldquo;{action.transcript}&rdquo;
              </p>
            )}

            {status === "answer" ? (
              <>
                <p className="leading-relaxed">{action.answer}</p>
                <button
                  onClick={dismiss}
                  className="btn-3d mt-5 min-h-12 w-full rounded-xl bg-brand font-bold text-white"
                >
                  Got it
                </button>
              </>
            ) : (
              <>
                <p className="text-lg font-medium">{action.summary}</p>
                {action.kind === "meal" && action.meal && (
                  <ul className="mt-3 flex flex-col gap-1 text-sm text-muted">
                    {action.meal.items.map((it, i) => (
                      <li key={i} className="flex justify-between gap-3">
                        <span>
                          {it.name} — {it.portion}
                        </span>
                        <span>{Math.round(it.calories)} kcal</span>
                      </li>
                    ))}
                  </ul>
                )}
                {action.kind === "workout" &&
                  action.workout?.exercises &&
                  action.workout.exercises.length > 0 && (
                    <ul className="mt-3 flex flex-col gap-1 text-sm text-muted">
                      {action.workout.exercises.map((ex, i) => (
                        <li key={i} className="flex justify-between gap-3">
                          <span>{ex.name}</span>
                          <span>
                            {ex.sets}×{ex.reps}
                            {ex.weight_kg ? ` @ ${ex.weight_kg}kg` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                {error && (
                  <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>
                )}
                <div className="mt-5 flex gap-3">
                  <button
                    onClick={dismiss}
                    className="min-h-12 flex-1 rounded-xl border border-line bg-card font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirm}
                    disabled={status === "saving"}
                    className="btn-3d min-h-12 flex-[2] rounded-xl bg-brand font-bold text-white disabled:opacity-60"
                  >
                    {status === "saving" ? "Saving…" : "Yes, log it"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
