"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { saveTaskOrderAction } from "@/lib/actions";
import {
  COLUMNS,
  COLUMN_LABELS,
  categorySuggestions,
  columnDropId,
  filtersAreActive,
  isClaimActive,
  orderFromTasks,
  PLATFORMS,
  PLATFORM_LABELS,
  reorderTasks,
  taskMatchesFilter,
  type ColumnId,
  type TaskFilter,
} from "@/lib/domain";
import type { Role } from "@/lib/domain";
import type { TaskView } from "@/lib/types";
import type { DirectoryPerson } from "@/lib/directory";
import { projectHref, taskHref, taskIdFromPath } from "@/lib/paths";
import { ActorName } from "./agent-badge";
import { DeadlineBadge, deadlineCardClass, useDeadlineTone } from "./deadline-badge";
import { TaskDialog, effortLabel, platformLabel } from "./task-dialog";
import { fieldClass, primaryButtonClass } from "./ui";
import { SelectField, type MenuOption } from "./select-field";

const DOT: Record<ColumnId, string> = {
  backlog: "bg-neutral-400",
  in_progress: "bg-progress",
  done: "bg-done",
};

export function Board({
  projectId,
  platformEnabled,
  role,
  initialTasks,
  currentUserId,
  generatedAt,
  people,
  peopleError,
}: {
  projectId: string;
  platformEnabled: boolean;
  role: Role;
  initialTasks: TaskView[];
  currentUserId: string;
  generatedAt: number;
  people: DirectoryPerson[];
  peopleError: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  const serialized = JSON.stringify(initialTasks);
  const [snapshot, setSnapshot] = useState(serialized);
  const [tasks, setTasks] = useState(initialTasks);
  if (snapshot !== serialized) {
    setSnapshot(serialized);
    setTasks(initialTasks);
  }

  const [category, setCategory] = useState("");
  const [creatorId, setCreatorId] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [platform, setPlatform] = useState("");
  const [days, setDays] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const filter: TaskFilter = {
    category: category || null,
    creatorId: creatorId || null,
    assigneeId: assigneeId || null,
    platform: platformEnabled && platform ? platform : null,
    youngerThanDays: Number(days) > 0 ? Number(days) : null,
  };
  const filtering = filtersAreActive(filter);
  const canEdit = role === "owner" || role === "edit";
  const canDrag = canEdit && !filtering;
  const visible = tasks.filter((task) => taskMatchesFilter(task, filter, generatedAt));
  const suggestions = categorySuggestions(tasks.map((task) => task.category));
  const creators = [...new Map(tasks.map((task) => [task.creatorId, task.creatorName])).entries()]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const assignees = [
    ...new Map(
      tasks.flatMap((task) => (task.assigneeId && task.assigneeName ? [[task.assigneeId, task.assigneeName] as const] : [])),
    ).entries(),
  ]
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const activeTask = tasks.find((task) => task.id === activeId) ?? null;
  const openTaskId = taskIdFromPath(pathname, projectId);
  const openTask = openTaskId ? (tasks.find((task) => task.id === openTaskId) ?? null) : null;
  const mode = creating ? { type: "create" as const } : openTask ? { type: "edit" as const, task: openTask } : null;
  const missingSharedTask = Boolean(openTaskId && !openTask && !creating);
  const activeTone = useDeadlineTone(activeTask?.deadline, generatedAt);

  function closeDialog() {
    if (creating) {
      setCreating(false);
      return;
    }
    if (openTaskId) router.push(projectHref(projectId));
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveId(null);
    if (!canDrag || !event.over) return;
    const now = new Date().toISOString();
    const next = reorderTasks(tasks, String(event.active.id), String(event.over.id), now);
    if (!next) return;
    const previous = tasks;
    setTasks(next);
    startTransition(async () => {
      const result = await saveTaskOrderAction(projectId, orderFromTasks(next));
      if (!result.ok) {
        setTasks(previous);
        setError(result.error);
        return;
      }
      setError(null);
      router.refresh();
    });
  }

  return (
    <div>
      <div className={"mb-5 grid gap-3 rounded-2xl border border-border bg-background p-4 shadow-xs sm:grid-cols-2 " + (platformEnabled ? "xl:grid-cols-6" : "xl:grid-cols-5")}>
        <FilterSelect
          label="Category"
          value={category}
          onChange={setCategory}
          options={[{ value: "", label: "Any category" }, ...suggestions.map((name) => ({ value: name, label: name }))]}
        />
        <FilterSelect
          label="Creator"
          value={creatorId}
          onChange={setCreatorId}
          options={[{ value: "", label: "Anyone" }, ...creators.map((creator) => ({ value: creator.id, label: creator.name }))]}
        />
        <FilterSelect
          label="Assignee"
          value={assigneeId}
          onChange={setAssigneeId}
          options={[{ value: "", label: "Anyone" }, ...assignees.map((person) => ({ value: person.id, label: person.name }))]}
        />
        {platformEnabled ? (
          <FilterSelect
            label="Platform"
            value={platform}
            onChange={setPlatform}
            options={[
              { value: "", label: "Any platform" },
              ...PLATFORMS.map((value) => ({ value, label: PLATFORM_LABELS[value] })),
            ]}
          />
        ) : null}
        <label className="block text-xs font-medium text-muted-foreground">
          Younger than (days)
          <input
            type="number"
            min={1}
            value={days}
            onChange={(event) => setDays(event.target.value)}
            placeholder="Any age"
            className={`${fieldClass} mt-1`}
          />
        </label>
        <div className="flex items-end">
          <button
            type="button"
            className="text-sm font-medium text-brand transition-colors hover:text-brand-strong disabled:text-muted-foreground"
            disabled={!filtering}
            onClick={() => {
              setCategory("");
              setCreatorId("");
              setAssigneeId("");
              setPlatform("");
              setDays("");
            }}
          >
            Clear filters
          </button>
        </div>
      </div>

      {filtering && canEdit ? (
        <p className="mb-3 text-sm text-muted-foreground">Clear the filters to drag tasks.</p>
      ) : null}
      {error ? <p className="mb-3 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">{error}</p> : null}
      {missingSharedTask ? (
        <p className="mb-3 rounded-lg border border-critical/20 bg-critical/5 px-3 py-2 text-sm text-critical">
          This task is not on the board. It may have been deleted.
        </p>
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="grid gap-4 md:grid-cols-3">
          {COLUMNS.map((column) => (
            <Column
              key={column}
              platformEnabled={platformEnabled}
              column={column}
              tasks={visible.filter((task) => task.column === column)}
              canDrag={canDrag}
              canEdit={canEdit}
              projectId={projectId}
              generatedAt={generatedAt}
              onCreate={() => setCreating(true)}
            />
          ))}
        </div>
        <DragOverlay>
          {activeTask ? (
            <article
              className={`rounded-xl border px-3.5 py-3 shadow-lg ${deadlineCardClass(activeTone)}`}
            >
              <CardBody task={activeTask} generatedAt={generatedAt} platformEnabled={platformEnabled} />
            </article>
          ) : null}
        </DragOverlay>
      </DndContext>

      <TaskDialog
        projectId={projectId}
        platformEnabled={platformEnabled}
        mode={mode}
        suggestions={suggestions}
        canEditTasks={canEdit}
        currentUserId={currentUserId}
        generatedAt={generatedAt}
        people={people}
        peopleError={peopleError}
        onClose={closeDialog}
      />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: MenuOption[];
}) {
  return (
    <label className="block text-xs font-medium text-muted-foreground">
      {label}
      <SelectField className="mt-1" value={value} onValueChange={onChange} options={options} />
    </label>
  );
}

function Column({
  column,
  platformEnabled,
  tasks,
  canDrag,
  canEdit,
  projectId,
  generatedAt,
  onCreate,
}: {
  column: ColumnId;
  platformEnabled: boolean;
  tasks: TaskView[];
  canDrag: boolean;
  canEdit: boolean;
  projectId: string;
  generatedAt: number;
  onCreate: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnDropId(column) });
  return (
    <section className={`rounded-2xl border p-3.5 transition-colors ${isOver ? "border-brand bg-brand-soft/40" : "border-border bg-muted/60"}`}>
      <header className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <span className={`h-2.5 w-2.5 rounded-full ${DOT[column]}`} />
          {COLUMN_LABELS[column]}
          <span className="rounded-full border border-border/80 bg-background px-2 py-0.5 text-xs font-medium text-muted-foreground">{tasks.length}</span>
        </h2>
        {column === "backlog" && canEdit ? (
          <button type="button" className={primaryButtonClass} onClick={onCreate}>
            Add task
          </button>
        ) : null}
      </header>
      <SortableContext items={tasks.map((task) => task.id)} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className="flex min-h-48 flex-col gap-2">
          {tasks.length === 0 ? <p className="px-1 text-sm text-muted-foreground">No tasks</p> : null}
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} platformEnabled={platformEnabled} canDrag={canDrag} href={taskHref(projectId, task.id)} generatedAt={generatedAt} />
          ))}
        </div>
      </SortableContext>
    </section>
  );
}

function TaskCard({
  task,
  platformEnabled,
  canDrag,
  href,
  generatedAt,
}: {
  task: TaskView;
  platformEnabled: boolean;
  canDrag: boolean;
  href: string;
  generatedAt: number;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !canDrag,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  const tone = useDeadlineTone(task.deadline, generatedAt);

  return (
    <article
      ref={setNodeRef}
      style={style}
      className={`rounded-xl border px-3.5 py-3 shadow-xs transition-all duration-150 hover:shadow-sm ${deadlineCardClass(tone)} ${isDragging ? "opacity-40" : ""}`}
    >
      <div className="flex gap-2">
        {canDrag ? (
          <button
            type="button"
            className="mt-0.5 cursor-grab touch-none text-muted-foreground hover:text-foreground"
            aria-label={`Drag ${task.title}`}
            {...attributes}
            {...listeners}
          >
            <Grip />
          </button>
        ) : null}
        <Link href={href} className="min-w-0 flex-1 text-left">
          <CardBody task={task} generatedAt={generatedAt} platformEnabled={platformEnabled} />
        </Link>
      </div>
    </article>
  );
}

function CardBody({ task, generatedAt, platformEnabled }: { task: TaskView; generatedAt: number; platformEnabled: boolean }) {
  const effort = effortLabel(task.effort);
  const platform = platformEnabled ? platformLabel(task.platform) : null;
  const claimed = isClaimActive(task, generatedAt);
  return (
    <>
      <h3 className="font-medium leading-snug text-foreground">{task.title}</h3>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
        {platform ? <span className="rounded-full bg-muted px-2 py-0.5 font-medium text-foreground">{platform}</span> : null}
        {task.category ? <span className="rounded-full border border-border bg-background px-2 py-0.5 text-muted-foreground">{task.category}</span> : null}
        {effort ? <span className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand-strong">{effort}</span> : null}
        {task.deadline ? <DeadlineBadge deadline={task.deadline} generatedAt={generatedAt} /> : null}
        {claimed && task.claimedBy && task.claimedByName ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/80 bg-amber-50 px-2 py-0.5 font-medium text-amber-900">
            Claimed by <ActorName id={task.claimedBy} name={task.claimedByName} />
          </span>
        ) : null}
        {task.assigneeId && task.assigneeName ? (
          <span className="inline-flex items-center gap-1 text-foreground">
            Assigned to <ActorName id={task.assigneeId} name={task.assigneeName} />
          </span>
        ) : null}
        <ActorName id={task.creatorId} name={task.creatorName} className="text-muted-foreground" />
        {task.comments.length > 0 ? (
          <span className="text-muted-foreground">
            {task.comments.length} {task.comments.length === 1 ? "comment" : "comments"}
          </span>
        ) : null}
      </div>
    </>
  );
}

function Grip() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="4" cy="3" r="1.2" fill="currentColor" />
      <circle cx="10" cy="3" r="1.2" fill="currentColor" />
      <circle cx="4" cy="7" r="1.2" fill="currentColor" />
      <circle cx="10" cy="7" r="1.2" fill="currentColor" />
      <circle cx="4" cy="11" r="1.2" fill="currentColor" />
      <circle cx="10" cy="11" r="1.2" fill="currentColor" />
    </svg>
  );
}
