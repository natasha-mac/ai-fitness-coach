import LoginCard from "@/components/LoginCard";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 px-6 pb-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand text-3xl font-bold text-white">
          C
        </div>
        <h1 className="text-3xl font-semibold">Coach</h1>
        <p className="text-muted">
          Your personal AI fitness coach. Plans that adapt to what you actually
          do — no judgment, just progress.
        </p>
      </div>

      <LoginCard hadError={error === "auth"} />

      <p className="text-center text-xs text-muted">
        Guidance from this app is informational, not medical advice.
      </p>
    </main>
  );
}
