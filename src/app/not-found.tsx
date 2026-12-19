import Link from "next/link";
import { primaryButtonClass } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-24">
      <div className="rounded-2xl border border-border bg-background p-8 text-center shadow-xs">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Not available</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This page does not exist, or you do not have access to it.
        </p>
        <Link href="/projects" className={`${primaryButtonClass} mt-6`}>
          Back to projects
        </Link>
      </div>
    </main>
  );
}
