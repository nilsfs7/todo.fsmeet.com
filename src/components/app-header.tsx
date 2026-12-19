import Link from "next/link";
import type { Session } from "@/lib/session-token";
import { LogoFSMeet } from "./logo";

export function AppHeader({ session }: { session: Session }) {
  return (
    <header
      role="banner"
      className="sticky top-0 z-50 w-full shrink-0 border-b border-border/70 bg-background/80 pt-[max(0px,env(safe-area-inset-top))] backdrop-blur-xl supports-[backdrop-filter]:bg-background/70"
    >
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6 md:px-8">
        <Link href="/projects" className="flex shrink-0 items-center transition-opacity hover:opacity-90">
          <LogoFSMeet />
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="flex items-center gap-2.5 text-muted-foreground">
            <Avatar name={session.displayName} picture={session.picture} />
            <span className="max-w-40 truncate font-medium text-foreground">{session.displayName}</span>
          </span>
          <form action="/api/auth/logout" method="post">
            <button
              type="submit"
              className="rounded-lg px-2.5 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              Sign out
            </button>
          </form>
        </div>
      </div>
    </header>
  );
}

function Avatar({ name, picture }: { name: string; picture: string | null }) {
  if (picture) {
    return (
      // Profile photos are hosted by FSMeet and are not limited to one image domain.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={picture} alt="" className="h-8 w-8 rounded-full object-cover ring-1 ring-border" />
    );
  }
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">
      {initial}
    </span>
  );
}
