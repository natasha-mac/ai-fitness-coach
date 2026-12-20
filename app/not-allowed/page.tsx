import SignOutButton from "@/components/SignOutButton";

export default function NotAllowedPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-semibold">This app is private</h1>
      <p className="text-muted">
        Your Google account isn&apos;t on the invite list, so there&apos;s
        nothing to see here. If you think that&apos;s a mistake, ask the app
        owner to add you.
      </p>
      <div className="mt-2 flex justify-center">
        <SignOutButton label="Sign out" />
      </div>
    </main>
  );
}
