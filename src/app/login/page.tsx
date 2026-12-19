import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoFSMeet } from "@/components/logo";
import { primaryButtonClass } from "@/components/ui";
import { readSession } from "@/lib/session";
import { sanitizeReturnTo } from "@/lib/site";

const ERRORS: Record<string, string> = {
  config: "FSMeet login is not configured yet. Set FSMEET_OAUTH_CLIENT_ID and register the redirect URL.",
  denied: "FSMeet did not grant access.",
  state: "That login attempt expired. Try again.",
  exchange: "FSMeet login could not be completed.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const params = await searchParams;
  const session = await readSession();
  const returnTo = sanitizeReturnTo(params.returnTo);
  if (session) redirect(returnTo);

  const error = params.error ? (ERRORS[params.error] ?? params.error) : null;
  const start = `/api/auth/fsmeet/start?returnTo=${encodeURIComponent(returnTo)}`;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-16">
      <div className="rounded-2xl border border-border bg-background p-8 shadow-sm">
        <LogoFSMeet size="hero" />
        <h1 className="mt-6 text-2xl font-semibold tracking-tight text-foreground">Sign in to your boards</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          A board for the work you share with other FSMeet users. Sign in to continue.
        </p>
        {error ? (
          <p className="mt-5 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
            {error}
          </p>
        ) : null}
        <Link href={start} className={`${primaryButtonClass} mt-6 h-11 w-full rounded-xl text-base font-semibold`}>
          Sign in with FSMeet
        </Link>
      </div>
    </main>
  );
}
