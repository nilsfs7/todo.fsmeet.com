import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppHeader } from "@/components/app-header";
import { Board } from "@/components/board";
import { LocalTime } from "@/components/local-time";
import { quietButtonClass } from "@/components/ui";
import { getBoard, listAssignablePeople } from "@/lib/data";
import { listDirectoryUsers } from "@/lib/directory";
import { getDb } from "@/lib/db";
import type { Role } from "@/lib/domain";
import { projectHref } from "@/lib/paths";
import { readSession } from "@/lib/session";
import { requestNow, sanitizeReturnTo } from "@/lib/site";

const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  edit: "Can edit",
  read: "View only",
};

export async function loadProjectBoard(projectId: string) {
  const session = await readSession();
  if (!session) {
    const headerList = await headers();
    const returnTo = sanitizeReturnTo(headerList.get("x-todo-path") ?? projectHref(projectId));
    redirect(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }
  const board = await getBoard(getDb(), projectId, session.sub);
  if (!board) notFound();
  return { session, board };
}

export async function ProjectBoardScreen({ projectId }: { projectId: string }) {
  const { session, board } = await loadProjectBoard(projectId);
  const directory = board.project.publicRead ? await listDirectoryUsers() : { ok: true as const, people: [] };
  const people = await listAssignablePeople(
    getDb(),
    projectId,
    session.sub,
    directory.ok ? directory.people : [],
  );

  return (
    <>
      <AppHeader session={session} />
      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6 md:px-8">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 font-medium text-brand-strong">
                {ROLE_LABEL[board.role]}
              </span>
              {board.project.publicRead ? (
                <span className="rounded-full bg-muted px-2.5 py-0.5 font-medium text-muted-foreground">
                  Public to read
                </span>
              ) : null}
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">{board.project.title}</h1>
            {board.project.description ? (
              <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{board.project.description}</p>
            ) : null}
            <p className="mt-2 text-xs text-muted-foreground">
              Created <LocalTime iso={board.project.createdAt} />
              {board.role !== "owner" ? ` by ${board.project.ownerName}` : ""}
            </p>
          </div>
          {board.role === "owner" ? (
            <Link href={`/projects/${board.project.id}/settings`} className={quietButtonClass}>
              Settings
            </Link>
          ) : null}
        </div>
        <Board
          projectId={board.project.id}
          platformEnabled={board.project.platformEnabled}
          role={board.role}
          initialTasks={board.tasks}
          currentUserId={session.sub}
          generatedAt={requestNow()}
          people={people}
          peopleError={directory.ok ? null : directory.error}
        />
      </main>
    </>
  );
}
