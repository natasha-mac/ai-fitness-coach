export default function SetupNotice() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6">
      <h1 className="text-2xl font-semibold">Almost there</h1>
      <p className="text-muted">
        The app isn&apos;t connected to its database yet. Copy{" "}
        <code className="rounded bg-card px-1">.env.example</code> to{" "}
        <code className="rounded bg-card px-1">.env.local</code> and fill in the
        Supabase keys — full steps are in the README under &ldquo;Setup&rdquo;.
      </p>
    </main>
  );
}
