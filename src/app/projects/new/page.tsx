import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { SubmitButton } from "@/components/submit-button";
import { fieldClass } from "@/components/ui";
import { createProjectAction } from "@/lib/actions";
import { readSession } from "@/lib/session";
import { redirect } from "next/navigation";

export const metadata = { title: "New project" };

export default async function NewProjectPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await readSession();
  if (!session) redirect("/login");
  const { error } = await searchParams;

  return (
    <>
      <AppHeader session={session} />
      <main className="mx-auto max-w-xl px-4 py-8 sm:px-6">
        <Link href="/projects" className="text-sm font-medium text-brand hover:text-brand-strong">
          &larr; Back to projects
        </Link>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">New project</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          A project is one board with Backlog, In Progress, and Done.
        </p>
        {error ? (
          <p className="mt-4 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
            {error}
          </p>
        ) : null}
        <form
          action={createProjectAction}
          className="mt-6 space-y-4 rounded-2xl border border-border bg-background p-6 shadow-xs"
        >
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-foreground">Title</span>
            <input name="title" required maxLength={200} className={fieldClass} />
          </label>
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-foreground">Description</span>
            <textarea name="description" rows={4} maxLength={5000} className={fieldClass} placeholder="Optional" />
          </label>
          <div className="pt-1">
            <SubmitButton>Create project</SubmitButton>
          </div>
        </form>
      </main>
    </>
  );
}
