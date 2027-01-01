"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addCommentAction,
  createTaskAction,
  deleteCommentAction,
  deleteTaskAction,
  releaseTaskAction,
  updateCommentAction,
  updateTaskAction,
} from "@/lib/actions";
import {
  EFFORTS,
  EFFORT_LABELS,
  isAgentId,
  isClaimActive,
  PLATFORMS,
  PLATFORM_LABELS,
  type Effort,
  type Platform,
} from "@/lib/domain";
import type { DirectoryPerson } from "@/lib/directory";
import type { TaskView } from "@/lib/types";
import { projectHref, taskHref } from "@/lib/paths";
import { ActorName } from "./agent-badge";
import { CopyLinkButton } from "./copy-link-button";
import { LocalTime } from "./local-time";
import { dangerButtonClass, fieldClass, primaryButtonClass, quietButtonClass } from "./ui";
import { DateField } from "./date-field";
import { SelectField, SuggestField } from "./select-field";

type Mode = { type: "create" } | { type: "edit"; task: TaskView };

export function TaskDialog({
  projectId,
  platformEnabled,
  mode,
  suggestions,
  canEditTasks,
  currentUserId,
  generatedAt,
  people,
  peopleError,
  onClose,
}: {
  projectId: string;
  platformEnabled: boolean;
  mode: Mode | null;
  suggestions: string[];
  canEditTasks: boolean;
  currentUserId: string;
  generatedAt: number;
  people: DirectoryPerson[];
  peopleError: string | null;
  onClose: () => void;
}) {
  const ref = useDialog(mode !== null);

  return (
    <dialog
      ref={ref}
      className="task-dialog"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {mode ? (
      <div className="task-dialog-body p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-xl font-semibold tracking-tight text-foreground">{mode.type === "create" ? "New task" : "Task"}</h2>
          <div className="flex items-center gap-2">
            {mode.type === "edit" ? <CopyLinkButton path={taskHref(projectId, mode.task.id)} /> : null}
            <button type="button" className={quietButtonClass} onClick={onClose}>
              Close
            </button>
          </div>
        </div>
        <TaskForm
          platformEnabled={platformEnabled}
          key={mode.type === "edit" ? mode.task.id : "new"}
          projectId={projectId}
          mode={mode}
          suggestions={suggestions}
          canEditTasks={canEditTasks}
          generatedAt={generatedAt}
          people={people}
          peopleError={peopleError}
          onClose={onClose}
        />
        {mode.type === "edit" ? (
          <Comments
            projectId={projectId}
            task={mode.task}
            currentUserId={currentUserId}
          />
        ) : null}
      </div>
      ) : null}
    </dialog>
  );
}

function useDialog(open: boolean) {
  const [node, setNode] = useState<HTMLDialogElement | null>(null);
  useEffect(() => {
    if (!node) return;
    if (open && !node.open) node.showModal();
    if (!open && node.open) node.close();
    return () => {
      if (node.open) node.close();
    };
  }, [node, open]);
  return setNode;
}

function TaskForm({
  projectId,
  platformEnabled,
  mode,
  suggestions,
  canEditTasks,
  generatedAt,
  people,
  peopleError,
  onClose,
}: {
  projectId: string;
  platformEnabled: boolean;
  mode: Mode;
  suggestions: string[];
  canEditTasks: boolean;
  generatedAt: number;
  people: DirectoryPerson[];
  peopleError: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const task = mode.type === "edit" ? mode.task : null;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const locked = mode.type === "edit" && !canEditTasks;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const form = new FormData(event.currentTarget);
    const input = {
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      effort: String(form.get("effort") ?? ""),
      ...(platformEnabled ? { platform: String(form.get("platform") ?? "") } : {}),
      category: String(form.get("category") ?? ""),
      deadline: String(form.get("deadline") ?? ""),
      assigneeId: String(form.get("assignee") ?? ""),
    };
    setPending(true);
    if (mode.type === "create") {
      const result = await createTaskAction(projectId, input);
      setPending(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
      router.push(taskHref(projectId, result.id));
      router.refresh();
      return;
    }
    const result = await updateTaskAction(projectId, task!.id, input);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const activeClaim = Boolean(task && isClaimActive(task, generatedAt));

  async function onReleaseClaim() {
    if (!task) return;
    setPending(true);
    setError(null);
    const result = await releaseTaskAction(projectId, task.id);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  async function onDelete() {
    if (!task || !window.confirm("Delete this task?")) return;
    setPending(true);
    const result = await deleteTaskAction(projectId, task.id);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    router.push(projectHref(projectId));
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {error ? <p className="rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">{error}</p> : null}
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-foreground">Title</span>
        <input name="title" required maxLength={200} defaultValue={task?.title ?? ""} disabled={locked} className={fieldClass} />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-foreground">Description</span>
        <textarea
          name="description"
          rows={4}
          maxLength={5000}
          defaultValue={task?.description ?? ""}
          disabled={locked}
          className={fieldClass}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-foreground">Effort</span>
          <SelectField
            name="effort"
            defaultValue={task?.effort ?? ""}
            disabled={locked}
            options={[
              { value: "", label: "No estimate" },
              ...EFFORTS.map((effort) => ({ value: effort, label: EFFORT_LABELS[effort] })),
            ]}
          />
        </label>
        {platformEnabled ? (
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-foreground">Platform</span>
            <SelectField
              name="platform"
              defaultValue={task?.platform ?? ""}
              disabled={locked}
              options={[
                { value: "", label: "No platform" },
                ...PLATFORMS.map((platform) => ({ value: platform, label: PLATFORM_LABELS[platform] })),
              ]}
            />
          </label>
        ) : null}
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-foreground">Category</span>
          <SuggestField
            name="category"
            maxLength={80}
            defaultValue={task?.category ?? ""}
            disabled={locked}
            placeholder="Type or pick one"
            suggestions={suggestions}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-foreground">Deadline</span>
          <DateField name="deadline" defaultValue={task?.deadline ?? ""} disabled={locked} />
        </label>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block font-medium text-foreground">Assigned to</span>
        <SelectField
          name="assignee"
          defaultValue={task?.assigneeId ?? ""}
          disabled={locked}
          options={[
            { value: "", label: "Unassigned" },
            ...assigneeOptions(people, task).map((person) => ({
              value: person.id,
              label:
                person.isAgent || isAgentId(person.id)
                  ? `${person.name} (Agent)`
                  : person.name === person.username
                    ? person.username
                    : `${person.name} (${person.username})`,
            })),
          ]}
        />
        {peopleError ? <span className="mt-1 block text-xs text-critical">{peopleError}</span> : null}
        <span className="mt-1 block text-xs text-muted-foreground">Only people with access to this board can be assigned.</span>
      </label>
      {mode.type === "create" ? (
        <p className="text-xs text-muted-foreground">New tasks are added to Backlog. Categories already used in this project are suggested.</p>
      ) : (
        <>
          {activeClaim && task?.claimedBy && task.claimedByName ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
              <div>
                <p className="font-medium">
                  Claimed by <ActorName id={task.claimedBy} name={task.claimedByName} />
                </p>
                <p className="mt-0.5 text-amber-900/80">
                  Lease expires <LocalTime iso={task.claimExpiresAt} />
                </p>
              </div>
              {canEditTasks ? (
                <button
                  type="button"
                  className={quietButtonClass}
                  onClick={onReleaseClaim}
                  disabled={pending}
                >
                  Release claim
                </button>
              ) : null}
            </div>
          ) : null}
          <dl className="grid grid-cols-2 gap-2 rounded-xl border border-border/80 bg-canvas px-3.5 py-2.5 text-xs text-muted-foreground">
            <div>
              <dt>Creator</dt>
              <dd className="font-medium text-foreground">
                {task ? <ActorName id={task.creatorId} name={task.creatorName} /> : null}
              </dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd className="font-medium text-foreground">
                <LocalTime iso={task?.createdAt ?? null} />
              </dd>
            </div>
            <div>
              <dt>Started</dt>
              <dd className="font-medium text-foreground">
                <LocalTime iso={task?.startedAt ?? null} />
              </dd>
            </div>
            <div>
              <dt>Finished</dt>
              <dd className="font-medium text-foreground">
                <LocalTime iso={task?.completedAt ?? null} />
              </dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd className="font-mono font-medium text-foreground">v{task?.version ?? 1}</dd>
            </div>
          </dl>
        </>
      )}
      {locked ? null : (
        <div className="flex items-center justify-between gap-3 pt-1">
          {task ? (
            <button type="button" className={dangerButtonClass} onClick={onDelete} disabled={pending}>
              Delete task
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className={primaryButtonClass} disabled={pending}>
            {pending ? "Saving…" : mode.type === "create" ? "Create task" : "Save task"}
          </button>
        </div>
      )}
    </form>
  );
}

function assigneeOptions(
  people: DirectoryPerson[],
  task: TaskView | null,
): Array<Pick<DirectoryPerson, "id" | "username" | "name" | "isAgent">> {
  if (!task?.assigneeId || people.some((person) => person.id === task.assigneeId)) return people;
  return [
    {
      id: task.assigneeId,
      username: task.assigneeId,
      name: task.assigneeName || task.assigneeId,
      isAgent: isAgentId(task.assigneeId),
    },
    ...people,
  ];
}

function Comments({
  projectId,
  task,
  currentUserId,
}: {
  projectId: string;
  task: TaskView;
  currentUserId: string;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  async function onAdd(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    const result = await addCommentAction(projectId, task.id, body);
    setPending(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBody("");
    setError(null);
    router.refresh();
  }

  return (
    <section className="mt-6 border-t border-border pt-4">
      <h3 className="mb-3 text-sm font-semibold text-foreground">Comments</h3>
      <ul className="space-y-3">
        {task.comments.length === 0 ? <li className="text-sm text-muted-foreground">No comments yet.</li> : null}
        {task.comments.map((comment) => (
          <li key={comment.id} className="rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <div className="mb-1 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
              <ActorName id={comment.authorId} name={comment.authorName} className="font-medium text-foreground" />
              <span>
                <LocalTime iso={comment.createdAt} />
                {comment.updatedAt ? " · edited" : ""}
              </span>
            </div>
            {editingId === comment.id ? (
              <CommentEditor
                initial={comment.body}
                onCancel={() => setEditingId(null)}
                onSave={async (next) => {
                  const result = await updateCommentAction(projectId, comment.id, next);
                  if (!result.ok) return result.error;
                  setEditingId(null);
                  router.refresh();
                  return null;
                }}
              />
            ) : (
              <>
                <p className="whitespace-pre-wrap text-sm">{comment.body}</p>
                {comment.authorId === currentUserId ? (
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="text-xs font-medium text-brand hover:text-brand-strong" onClick={() => setEditingId(comment.id)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      className="text-xs font-medium text-critical hover:text-critical-dark"
                      onClick={async () => {
                        if (!window.confirm("Delete this comment?")) return;
                        const result = await deleteCommentAction(projectId, comment.id);
                        if (!result.ok) {
                          setError(result.error);
                          return;
                        }
                        router.refresh();
                      }}
                    >
                      Delete
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={onAdd} className="mt-3 space-y-2">
        {error ? <p className="text-sm text-critical">{error}</p> : null}
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          rows={3}
          maxLength={5000}
          placeholder="Add a comment"
          className={fieldClass}
        />
        <button type="submit" className={primaryButtonClass} disabled={pending}>
          {pending ? "Saving…" : "Add comment"}
        </button>
      </form>
    </section>
  );
}

function CommentEditor({
  initial,
  onCancel,
  onSave,
}: {
  initial: string;
  onCancel: () => void;
  onSave: (body: string) => Promise<string | null>;
}) {
  const [body, setBody] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        const message = await onSave(body);
        setPending(false);
        setError(message);
      }}
      className="space-y-2"
    >
      <textarea value={body} onChange={(event) => setBody(event.target.value)} rows={3} className={fieldClass} />
      {error ? <p className="text-xs text-critical">{error}</p> : null}
      <div className="flex gap-2">
        <button type="submit" className={primaryButtonClass} disabled={pending}>
          Save
        </button>
        <button type="button" className={quietButtonClass} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function effortLabel(effort: Effort | null): string | null {
  return effort ? EFFORT_LABELS[effort] : null;
}

export function platformLabel(platform: Platform | null): string | null {
  return platform ? PLATFORM_LABELS[platform] : null;
}
