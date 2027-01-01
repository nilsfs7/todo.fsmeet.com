import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AgentsSettings } from "@/components/agents-settings";
import { AppHeader } from "@/components/app-header";
import { InvitePersonField } from "@/components/invite-person-field";
import { RoleSelect } from "@/components/role-select";
import { SelectField } from "@/components/select-field";
import { ConfirmSubmit, SubmitButton } from "@/components/submit-button";
import { dangerButtonClass, fieldClass, quietButtonClass } from "@/components/ui";
import {
  deleteProjectAction,
  inviteMemberAction,
  removeMemberAction,
  updateMemberRoleAction,
  updateProjectAction,
} from "@/lib/actions";
import { getBoard, listMembers, listOwnerAgentsNotInProject, listProjectAgents } from "@/lib/data";
import { getDb } from "@/lib/db";
import { listDirectoryUsers } from "@/lib/directory";
import { readSession } from "@/lib/session";
import { getSiteUrl } from "@/lib/site";

async function requestOrigin(): Promise<string> {
  const headerList = await headers();
  const host = headerList.get("x-forwarded-host") ?? headerList.get("host");
  if (!host) return getSiteUrl();
  const proto = headerList.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

export const metadata = { title: "Project settings" };

export default async function ProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await readSession();
  if (!session) redirect("/login");
  const { id } = await params;
  const { error } = await searchParams;
  const db = getDb();
  const board = await getBoard(db, id, session.sub);
  if (!board) notFound();
  if (board.role !== "owner") redirect(`/projects/${id}`);
  const [members, agents, availableAgents, directory] = await Promise.all([
    listMembers(db, id, session.sub),
    listProjectAgents(db, id, session.sub),
    listOwnerAgentsNotInProject(db, id, session.sub),
    listDirectoryUsers(),
  ]);
  const taken = new Set<string>([
    session.sub,
    session.username,
    board.project.ownerId,
    ...(members.ok ? members.value.map((member) => member.username) : []),
  ]);
  const invitees = directory.ok ? directory.people.filter((person) => !taken.has(person.id) && !taken.has(person.username)) : [];
  const shareUrl = `${await requestOrigin()}/projects/${id}`;

  return (
    <>
      <AppHeader session={session} />
      <main className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
        <Link href={`/projects/${id}`} className="text-sm font-medium text-brand hover:text-brand-strong">
          &larr; Back to board
        </Link>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">{board.project.title}</p>
        {error ? (
          <p className="mt-4 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
            {error}
          </p>
        ) : null}

        <form
          action={updateProjectAction}
          className="mt-8 space-y-4 rounded-2xl border border-border bg-background p-6 shadow-xs"
        >
          <h2 className="text-base font-semibold text-foreground">Project</h2>
          <input type="hidden" name="projectId" value={id} />
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-foreground">Title</span>
            <input name="title" required maxLength={200} defaultValue={board.project.title} className={fieldClass} />
          </label>
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-foreground">Description</span>
            <textarea
              name="description"
              rows={4}
              maxLength={5000}
              defaultValue={board.project.description ?? ""}
              className={fieldClass}
            />
          </label>
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="publicRead"
              defaultChecked={board.project.publicRead}
              className="mt-1 h-4 w-4 rounded border-input accent-brand"
            />
            <span>
              <span className="font-medium text-foreground">Public to read</span>
              <span className="mt-0.5 block text-muted-foreground">
                Every signed-in user can view this board. They cannot edit it unless you invite them.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="platformEnabled"
              defaultChecked={board.project.platformEnabled}
              className="mt-1 h-4 w-4 rounded border-input accent-brand"
            />
            <span>
              <span className="font-medium text-foreground">Enable Platform</span>
              <span className="mt-0.5 block text-muted-foreground">
                Show the optional Platform field on tasks, platform badges on cards, and the platform filter.
                Disabling it hides these elements but keeps existing platform values.
              </span>
            </span>
          </label>
          <SubmitButton>Save project</SubmitButton>
        </form>

        <section className="mt-6 rounded-2xl border border-border bg-background p-6 shadow-xs">
          <h2 className="text-base font-semibold text-foreground">Link</h2>
          <p className="mt-1 text-sm text-muted-foreground">People who can view the project can open this address.</p>
          <input readOnly value={shareUrl} className={`${fieldClass} mt-3`} />
        </section>

        <section className="mt-6 rounded-2xl border border-border bg-background p-6 shadow-xs">
          <h2 className="text-base font-semibold text-foreground">People</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Search the FSMeet user list and invite someone. Read can view. Edit can change tasks.
          </p>
          {directory.ok ? (
            <form action={inviteMemberAction} className="mt-4 flex flex-col gap-3 sm:flex-row">
              <input type="hidden" name="projectId" value={id} />
              <InvitePersonField people={invitees} disabled={invitees.length === 0} />
              <SelectField
                name="role"
                defaultValue="read"
                ariaLabel="Access"
                className="sm:max-w-40"
                options={[
                  { value: "read", label: "Read" },
                  { value: "edit", label: "Edit" },
                ]}
              />
              <SubmitButton>Invite</SubmitButton>
            </form>
          ) : (
            <p className="mt-4 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
              {directory.error}
            </p>
          )}
          {directory.ok && invitees.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Everyone in the user list already has access.</p>
          ) : null}
          <ul className="mt-4 divide-y divide-border">
            {members.ok && members.value.length === 0 ? (
              <li className="py-3 text-sm text-muted-foreground">No invites yet.</li>
            ) : null}
            {members.ok
              ? members.value.map((member) => (
                  <li key={member.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <p className="font-medium text-foreground">{member.displayName}</p>
                      <p className="text-xs text-muted-foreground">{member.username}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <form action={updateMemberRoleAction}>
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="memberId" value={member.userId} />
                        <RoleSelect role={member.role} />
                      </form>
                      <form action={removeMemberAction}>
                        <input type="hidden" name="projectId" value={id} />
                        <input type="hidden" name="memberId" value={member.userId} />
                        <button type="submit" className={quietButtonClass}>
                          Remove
                        </button>
                      </form>
                    </div>
                  </li>
                ))
              : null}
          </ul>
        </section>

        <AgentsSettings
          projectId={id}
          agents={agents.ok ? agents.value : []}
          availableAgents={availableAgents.ok ? availableAgents.value : []}
        />

        <form
          action={deleteProjectAction}
          className="mt-6 rounded-2xl border border-critical/30 bg-background p-6 shadow-xs"
        >
          <h2 className="text-base font-semibold text-critical">Delete project</h2>
          <p className="mt-1 text-sm text-muted-foreground">Deletes the board, its tasks, and its comments.</p>
          <input type="hidden" name="projectId" value={id} />
          <div className="mt-4">
            <ConfirmSubmit message="Delete this project?" className={dangerButtonClass}>
              Delete project
            </ConfirmSubmit>
          </div>
        </form>
      </main>
    </>
  );
}
