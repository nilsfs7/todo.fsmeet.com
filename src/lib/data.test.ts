import assert from "node:assert/strict";
import test from "node:test";
import {
  addComment,
  addExistingAgentToProject,
  authenticateAgentToken,
  claimTask,
  createAgent,
  createProject,
  createTask,
  deleteComment,
  deleteProject,
  deleteTask,
  getBoard,
  getTask,
  inviteMember,
  listAssignableAgents,
  listAssignablePeople,
  listMembers,
  listProjectActivity,
  listProjectAgents,
  listVisibleProjects,
  moveTask,
  patchTask,
  regenerateAgentToken,
  releaseTask,
  revokeAgent,
  saveTaskOrder,
  updateComment,
  updateProject,
  updateTask,
  upsertUser,
} from "./data";
import { handleMcpRequest } from "./mcp";
import { isAssignableUserType, personLabel } from "./directory";
import mysql from "mysql2/promise";
import { ensureSchema, openTestDatabase, type Sql } from "./db";

async function fixture(): Promise<{
  db: Sql;
  projectOf: (userId: string, title: string) => Promise<string>;
}> {
  const db = await openTestDatabase();
  await upsertUser(db, { id: "ada", username: "ada", displayName: "Ada" });
  await upsertUser(db, { id: "bea", username: "bea", displayName: "Bea" });
  const projectOf = async (userId: string, title: string) => {
    const created = await createProject(db, userId, { title });
    if (!created.ok) throw new Error(created.error);
    return created.value;
  };
  return { db, projectOf };
}

test("tasks start in Backlog and categories stay inside the project", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Board");
    const other = await projectOf("ada", "Other");

    assert.equal((await createTask(db, project, "ada", { title: "Write spec", category: "Docs" })).ok, true);
    assert.equal((await createTask(db, project, "ada", { title: "Fix bug", category: "Docs" })).ok, true);

    const board = await getBoard(db, project, "ada");
    assert.ok(board);
    assert.deepEqual(
      board.tasks.map((task) => [task.column, task.position]),
      [
        ["backlog", 0],
        ["backlog", 1],
      ],
    );

    const only = await createTask(db, project, "ada", { title: "Unique", category: "Bug" });
    assert.equal(only.ok, true);
    if (!only.ok) return;
    await updateTask(db, project, "ada", only.value, { title: "Unique", category: "Defect" });
    const names = (await getBoard(db, project, "ada"))?.categories ?? [];
    assert.equal(names.includes("Bug"), false);
    assert.equal(names.includes("Defect"), true);
    assert.equal(names.includes("Docs"), true);

    const docsTask = (await getBoard(db, project, "ada"))?.tasks.find((task) => task.category === "Docs");
    assert.ok(docsTask);
    await updateTask(db, project, "ada", docsTask.id, { title: docsTask.title, category: "" });
    const remainingDocs = (await getBoard(db, project, "ada"))?.tasks.filter((task) => task.category === "Docs") ?? [];
    assert.equal(remainingDocs.length, 1);

    await updateTask(db, project, "ada", remainingDocs[0]!.id, { title: remainingDocs[0]!.title, category: "" });
    assert.equal((await getBoard(db, project, "ada"))?.categories.includes("Docs"), false);

    await createTask(db, other, "ada", { title: "Elsewhere", category: "Secret" });
    assert.equal((await getBoard(db, project, "ada"))?.categories.includes("Secret"), false);
    assert.deepEqual((await getBoard(db, other, "ada"))?.categories, ["Secret"]);
  } finally {
    await db.close();
  }
});

test("column moves stamp start and completion times", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Flow");
    const created = await createTask(db, project, "ada", { title: "Ship it" });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const now = "2026-10-31T15:00:00.000Z";

    assert.equal(
      (
        await saveTaskOrder(db, project, "ada", { backlog: [], in_progress: [created.value], done: [] }, now)
      ).ok,
      true,
    );
    let task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.column, "in_progress");
    assert.equal(task?.startedAt, now);
    assert.equal(task?.completedAt, null);

    const later = "2026-10-31T16:00:00.000Z";
    await saveTaskOrder(db, project, "ada", { backlog: [], in_progress: [], done: [created.value] }, later);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.startedAt, now);
    assert.equal(task?.completedAt, later);

    await saveTaskOrder(
      db,
      project,
      "ada",
      { backlog: [created.value], in_progress: [], done: [] },
      "2026-10-31T17:00:00.000Z",
    );
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.column, "backlog");
    assert.equal(task?.startedAt, now);
    assert.equal(task?.completedAt, null);
  } finally {
    await db.close();
  }
});

test("a task can be marked for web or mobile", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Clients");
    const created = await createTask(db, project, "ada", { title: "Login screen", platform: "mobile" });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    let task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.platform, "mobile");

    assert.equal((await updateTask(db, project, "ada", created.value, { title: "Login screen", platform: "web" })).ok, true);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.platform, "web");

    assert.equal((await updateTask(db, project, "ada", created.value, { title: "Login screen", platform: "" })).ok, true);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.platform, null);

    assert.equal((await createTask(db, project, "ada", { title: "Bad", platform: "desktop" })).ok, false);
  } finally {
    await db.close();
  }
});

test("a task can store a calendar-day deadline", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Dates");
    const created = await createTask(db, project, "ada", { title: "Ship board", deadline: "2026-12-31" });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    let task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.deadline, "2026-12-31");

    assert.equal((await updateTask(db, project, "ada", created.value, { title: "Ship board", deadline: "2027-01-15" })).ok, true);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.deadline, "2027-01-15");

    const patched = await patchTask(
      db,
      project,
      "ada",
      created.value,
      { deadline: null },
      { expectedVersion: task?.version ?? 1 },
    );
    assert.equal(patched.ok, true);
    if (!patched.ok) return;
    assert.equal(patched.value.deadline, null);

    assert.equal((await updateTask(db, project, "ada", created.value, { title: "Ship board", deadline: "" })).ok, true);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.deadline, null);

    assert.equal((await createTask(db, project, "ada", { title: "Bad", deadline: "2026-02-31" })).ok, false);
    assert.equal((await createTask(db, project, "ada", { title: "Bad", deadline: "31.12.2026" })).ok, false);
  } finally {
    await db.close();
  }
});

test("a task can be assigned to a person and unassigned again", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Crew");
    assert.equal(
      (
        await createTask(db, project, "ada", {
          title: "Hang lights",
          assignee: { id: "nils", username: "nils", displayName: "Nille", picture: null },
        })
      ).ok,
      false,
    );

    const created = await createTask(db, project, "ada", {
      title: "Hang lights",
      assignee: { id: "ada", username: "ada", displayName: "Ada", picture: null },
    });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    let task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.assigneeId, "ada");
    assert.equal(task?.assigneeName, "Ada");

    assert.equal((await inviteMember(db, project, "ada", "nils", "edit")).ok, true);
    assert.equal(
      (
        await updateTask(db, project, "ada", created.value, {
          title: "Hang lights",
          assignee: { id: "nils", username: "nils", displayName: "Nille", picture: null },
        })
      ).ok,
      true,
    );
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.assigneeId, "nils");
    assert.equal(task?.assigneeName, "Nille");

    await updateTask(db, project, "ada", created.value, { title: "Hang lights", category: "Stage" });
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.assigneeId, "nils");
    assert.equal(task?.category, "Stage");

    assert.equal((await updateTask(db, project, "ada", created.value, { title: "Hang lights", assignee: null })).ok, true);
    task = (await getBoard(db, project, "ada"))?.tasks[0];
    assert.equal(task?.assigneeId, null);
    assert.equal(task?.assigneeName, null);

    assert.equal((await inviteMember(db, project, "ada", "bea", "read")).ok, true);
    assert.equal(
      (
        await updateTask(db, project, "bea", created.value, {
          title: "Hang lights",
          assignee: { id: "c1", username: "c1", displayName: "Sera Knapp", picture: null },
        })
      ).ok,
      false,
    );

    const people = await listAssignablePeople(db, project, "ada");
    assert.deepEqual(
      people.map((person) => person.id).sort(),
      ["ada", "bea", "nils"],
    );

    assert.equal((await updateProject(db, project, "ada", { title: "Crew", publicRead: true })).ok, true);
    assert.equal(
      (
        await updateTask(db, project, "ada", created.value, {
          title: "Hang lights",
          assignee: { id: "c1", username: "c1", displayName: "Sera Knapp", picture: null },
        })
      ).ok,
      true,
    );
    const publicPeople = await listAssignablePeople(db, project, "ada", [
      { id: "c1", username: "c1", name: "Sera Knapp", picture: null },
      { id: "fan1", username: "fan1", name: "Fan", picture: null },
    ]);
    assert.equal(publicPeople.some((person) => person.id === "c1"), true);
    assert.equal(publicPeople.some((person) => person.id === "ada"), true);
  } finally {
    await db.close();
  }
});

test("directory names prefer a nickname, then a full name", () => {
  assert.equal(personLabel({ username: "nils", nickName: "Nille", firstName: "Nils", lastName: "Effinghausen" }), "Nille");
  assert.equal(personLabel({ username: "c1", nickName: "", firstName: "Sera", lastName: "Knapp" }), "Sera Knapp");
  assert.equal(personLabel({ username: "wffa", nickName: null, firstName: null, lastName: null }), "wffa");
  assert.equal(isAssignableUserType("freestyler"), true);
  assert.equal(isAssignableUserType("ADMINISTRATIVE"), false);
  assert.equal(isAssignableUserType("fan"), false);
  assert.equal(isAssignableUserType(undefined), true);
});

test("invites, public read, and comments follow the access rules", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Shared");
    const created = await createTask(db, project, "ada", { title: "Look" });
    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(await getBoard(db, project, "bea"), null);
    assert.equal((await inviteMember(db, project, "ada", "bea", "read", { displayName: "Bea FS", picture: null })).ok, true);
    assert.equal((await getBoard(db, project, "bea"))?.role, "read");
    const invited = await listMembers(db, project, "ada");
    assert.equal(invited.ok, true);
    if (invited.ok) assert.equal(invited.value.find((member) => member.username === "bea")?.displayName, "Bea FS");
    assert.equal(
      (await saveTaskOrder(db, project, "bea", { backlog: [], in_progress: [created.value], done: [] })).ok,
      false,
    );

    const comment = await addComment(db, project, "bea", created.value, "I can discuss this.");
    assert.equal(comment.ok, true);
    if (!comment.ok) return;
    assert.equal((await updateComment(db, project, "ada", comment.value, "Nope")).ok, false);
    assert.equal((await updateComment(db, project, "bea", comment.value, "Edited")).ok, true);
    assert.equal((await deleteComment(db, project, "ada", comment.value)).ok, false);
    assert.equal((await deleteComment(db, project, "bea", comment.value)).ok, true);

    assert.equal((await updateProject(db, project, "ada", { title: "Shared", publicRead: true })).ok, true);
    await upsertUser(db, { id: "cy", username: "cy", displayName: "Cy" });
    assert.equal((await getBoard(db, project, "cy"))?.role, "read");
    const visible = await listVisibleProjects(db, "cy");
    assert.equal(visible.publicBoards.some((item) => item.id === project), true);
    assert.equal(visible.owned.length, 0);
  } finally {
    await db.close();
  }
});

test("agent lifecycle: create, authenticate, regenerate, revoke, permissions", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Agent Board");
    const other = await projectOf("ada", "Second Board");
    await updateProject(db, other, "ada", { title: "Second Board", publicRead: true });

    const created = await createAgent(db, project, "ada", { name: "clean-rev", role: "edit" });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const { agent, token } = created.value;
    assert.equal(agent.id.startsWith("agent_"), true);
    assert.equal(token.startsWith("fsmt_"), true);

    // Human member list excludes agents; agent list includes it
    const members = await listMembers(db, project, "ada");
    assert.equal(members.ok, true);
    if (members.ok) assert.equal(members.value.length, 0);
    const agents = await listProjectAgents(db, project, "ada");
    assert.equal(agents.ok, true);
    if (agents.ok) assert.equal(agents.value.length, 1);

    // Auth works and updates lastUsedAt
    const authed = await authenticateAgentToken(db, token, "2026-12-20T18:00:00.000Z");
    assert.ok(authed);
    assert.equal(authed.id, agent.id);
    assert.equal(authed.lastUsedAt, "2026-12-20T18:00:00.000Z");

    // Agent sees only projects it is a member of (not public-read boards)
    const visible = await listVisibleProjects(db, agent.id);
    assert.equal(visible.shared.length, 1);
    assert.equal(visible.publicBoards.length, 0);

    // Owner can add existing agent to second project
    assert.equal((await addExistingAgentToProject(db, other, "ada", agent.id, "read")).ok, true);
    const visible2 = await listVisibleProjects(db, agent.id);
    assert.equal(visible2.shared.length, 2);

    // Agent can create task and comment, can assign itself, but CANNOT delete task or manage project
    const t = await createTask(db, project, agent.id, { title: "Agent task", assigneeId: agent.id });
    assert.equal(t.ok, true);
    if (!t.ok) return;
    const del = await deleteTask(db, project, agent.id, t.value);
    assert.equal(del.ok, false);
    if (!del.ok) assert.equal(del.code, "forbidden");

    assert.equal((await createProject(db, agent.id, { title: "Nope" })).ok, false);
    assert.equal((await deleteProject(db, project, agent.id)).ok, false);
    assert.equal((await inviteMember(db, project, agent.id, "bea", "read")).ok, false);

    // Assignable agents list includes active agent
    const assignable = await listAssignableAgents(db, project, "ada");
    assert.equal(assignable.some((a) => a.id === agent.id && a.isAgent), true);

    // Regenerate invalidates old token and enables new token
    const regen = await regenerateAgentToken(db, project, "ada", agent.id);
    assert.equal(regen.ok, true);
    if (!regen.ok) return;
    assert.equal(await authenticateAgentToken(db, token), null);
    assert.ok(await authenticateAgentToken(db, regen.value.token));

    // Revoke immediately invalidates token; tasks remain
    assert.equal((await revokeAgent(db, project, "ada", agent.id)).ok, true);
    assert.equal(await authenticateAgentToken(db, regen.value.token), null);
    const taskAfterRevoke = await getTask(db, project, "ada", t.value);
    assert.equal(taskAfterRevoke.ok, true);
    if (taskAfterRevoke.ok) assert.equal(taskAfterRevoke.value.creatorName, "clean-rev");
  } finally {
    await db.close();
  }
});

test("claims, leases, optimistic locking, and activity log", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Coord");
    const a1 = await createAgent(db, project, "ada", { name: "bot-one", role: "edit" });
    const a2 = await createAgent(db, project, "ada", { name: "bot-two", role: "edit" });
    assert.equal(a1.ok && a2.ok, true);
    if (!a1.ok || !a2.ok) return;
    const bot1 = a1.value.agent.id;
    const bot2 = a2.value.agent.id;

    const created = await createTask(db, project, "ada", { title: "Build API" });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const taskId = created.value;

    const t0 = "2026-12-20T18:00:00.000Z";
    const t1 = "2026-12-20T18:10:00.000Z";
    const tExpired = "2026-12-20T18:35:00.000Z";

    // bot1 claims for 30 min -> version becomes 2
    const claimed = await claimTask(db, project, bot1, taskId, { leaseMinutes: 30, now: t0 });
    assert.equal(claimed.ok, true);
    if (!claimed.ok) return;
    assert.equal(claimed.value.claimedBy, bot1);
    assert.equal(claimed.value.version, 2);

    // bot2 cannot claim, patch, move, or release while bot1 holds active lease
    const claimConflict = await claimTask(db, project, bot2, taskId, { now: t1 });
    assert.equal(claimConflict.ok, false);
    if (!claimConflict.ok) assert.equal(claimConflict.code, "conflict");

    const patchConflict = await patchTask(db, project, bot2, taskId, { title: "Hijack" }, { expectedVersion: 2, now: t1 });
    assert.equal(patchConflict.ok, false);
    if (!patchConflict.ok) assert.equal(patchConflict.code, "conflict");

    const relConflict = await releaseTask(db, project, bot2, taskId, { now: t1 });
    assert.equal(relConflict.ok, false);
    if (!relConflict.ok) assert.equal(relConflict.code, "conflict");

    // bot1 with stale version 1 gets 409 version conflict with current task
    const verConflict = await patchTask(db, project, bot1, taskId, { title: "Stale" }, { expectedVersion: 1, now: t1 });
    assert.equal(verConflict.ok, false);
    if (!verConflict.ok) {
      assert.equal(verConflict.code, "conflict");
      assert.equal(verConflict.current?.version, 2);
    }

    // bot1 updates with version 2 -> version 3, then moves to in_progress -> version 4
    const patched = await patchTask(db, project, bot1, taskId, { title: "Build REST API" }, { expectedVersion: 2, now: t1 });
    assert.equal(patched.ok, true);
    if (!patched.ok) return;
    assert.equal(patched.value.version, 3);

    const moved = await moveTask(db, project, bot1, taskId, { column: "in_progress", expectedVersion: 3, now: t1 });
    assert.equal(moved.ok, true);
    if (!moved.ok) return;
    assert.equal(moved.value.column, "in_progress");
    assert.equal(moved.value.version, 4);

    // After lease expires, bot2 can claim
    const reclaimed = await claimTask(db, project, bot2, taskId, { leaseMinutes: 15, now: tExpired });
    assert.equal(reclaimed.ok, true);
    if (!reclaimed.ok) return;
    assert.equal(reclaimed.value.claimedBy, bot2);

    // Human (ada) can override/release bot2's active claim
    const humanReleased = await releaseTask(db, project, "ada", taskId, { now: tExpired });
    assert.equal(humanReleased.ok, true);
    if (!humanReleased.ok) return;
    assert.equal(humanReleased.value.claimedBy, null);

    // Activity log captured human + agent actions
    const act = await listProjectActivity(db, project, "ada", { taskId });
    assert.equal(act.ok, true);
    if (!act.ok) return;
    const actions = act.value.map((a) => a.action);
    assert.equal(actions.includes("task.created"), true);
    assert.equal(actions.includes("task.claimed"), true);
    assert.equal(actions.includes("task.updated"), true);
    assert.equal(actions.includes("task.moved"), true);
    assert.equal(actions.includes("task.released"), true);
  } finally {
    await db.close();
  }
});

test("MCP JSON-RPC initialize, tools/list, and tools/call work end-to-end", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "MCP Board");
    const created = await createAgent(db, project, "ada", { name: "mcp-bot", role: "edit" });
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const authed = await authenticateAgentToken(db, created.value.token);
    assert.ok(authed);

    const init = await handleMcpRequest(db, authed, { jsonrpc: "2.0", id: 1, method: "initialize" });
    assert.equal(init.status, 200);

    const notif = await handleMcpRequest(db, authed, { jsonrpc: "2.0", method: "notifications/initialized" });
    assert.equal(notif.status, 202);

    const list = await handleMcpRequest(db, authed, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    assert.equal(list.status, 200);
    if (list.status === 200) {
      const tools = (list.body.result as { tools: Array<{ name: string }> }).tools;
      assert.equal(tools.length, 12);
    }

    const createCall = await handleMcpRequest(db, authed, {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "create_task", arguments: { projectId: project, title: "From MCP" } },
    });
    assert.equal(createCall.status, 200);
    if (createCall.status === 200) {
      const result = createCall.body.result as { content: Array<{ text: string }>; isError?: boolean };
      assert.equal(Boolean(result.isError), false);
      const parsed = JSON.parse(result.content[0]!.text) as { task: { id: string; title: string; version: number } };
      assert.equal(parsed.task.title, "From MCP");
      assert.equal(parsed.task.version, 1);
    }
  } finally {
    await db.close();
  }
});

test("only the owner can toggle Platform and disabling it preserves task platforms", async () => {
  const { db, projectOf } = await fixture();
  try {
    const project = await projectOf("ada", "Optional platform");
    assert.equal((await getBoard(db, project, "ada"))?.project.platformEnabled, false);
    assert.equal((await listVisibleProjects(db, "ada")).owned[0]?.platformEnabled, false);

    const none = await createTask(db, project, "ada", { title: "No platform" });
    const nullable = await createTask(db, project, "ada", { title: "Null platform", platform: null });
    const withPlatform = await createTask(db, project, "ada", { title: "With platform", platform: "mobile" });
    assert.ok(none.ok && nullable.ok && withPlatform.ok);

    const platformOf = async (id: string) => {
      const result = await getTask(db, project, "ada", id);
      assert.ok(result.ok);
      return result.value.platform;
    };
    assert.equal(await platformOf(none.value), null);
    assert.equal(await platformOf(nullable.value), null);
    assert.equal(await platformOf(withPlatform.value), "mobile");

    assert.equal((await inviteMember(db, project, "ada", "bea", "edit")).ok, true);
    const agent = await createAgent(db, project, "ada", { name: "platform-bot", role: "edit" });
    assert.ok(agent.ok);
    for (const actor of ["bea", agent.value.agent.id]) {
      const denied = await updateProject(db, project, actor, {
        title: "Optional platform",
        publicRead: false,
        platformEnabled: true,
      });
      assert.equal(denied.ok, false);
      if (!denied.ok) assert.equal(denied.code, "forbidden");
    }
    assert.equal((await getBoard(db, project, "ada"))?.project.platformEnabled, false);

    const setEnabled = async (platformEnabled: boolean) => {
      assert.equal(
        (await updateProject(db, project, "ada", { title: "Optional platform", publicRead: false, platformEnabled })).ok,
        true,
      );
    };
    await setEnabled(true);
    assert.equal((await getBoard(db, project, "bea"))?.project.platformEnabled, true);
    assert.equal((await updateProject(db, project, "ada", { title: "Renamed", publicRead: false })).ok, true);
    assert.equal((await getBoard(db, project, "ada"))?.project.platformEnabled, true);

    await setEnabled(false);
    assert.equal((await getBoard(db, project, "ada"))?.project.platformEnabled, false);
    assert.equal(await platformOf(withPlatform.value), "mobile");

    // Editing through the board while the field is hidden keeps the stored value.
    assert.equal((await updateTask(db, project, "ada", withPlatform.value, { title: "Edited" })).ok, true);
    assert.equal(await platformOf(withPlatform.value), "mobile");

    let current = await getTask(db, project, "ada", withPlatform.value);
    assert.ok(current.ok);
    const patched = await patchTask(
      db,
      project,
      agent.value.agent.id,
      withPlatform.value,
      { title: "Patched" },
      { expectedVersion: current.value.version },
    );
    assert.ok(patched.ok);
    assert.equal(patched.value.platform, "mobile");

    // Explicit values are stored even when the board has Platform disabled.
    const changed = await patchTask(
      db,
      project,
      agent.value.agent.id,
      withPlatform.value,
      { platform: "web" },
      { expectedVersion: patched.value.version },
    );
    assert.ok(changed.ok);
    assert.equal(changed.value.platform, "web");

    const authed = await authenticateAgentToken(db, agent.value.token);
    assert.ok(authed);
    const call = async (name: string, args: Record<string, unknown>) => {
      const response = await handleMcpRequest(db, authed, {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      });
      assert.equal(response.status, 200);
      if (response.status !== 200) throw new Error("Unexpected MCP response");
      const result = response.body.result as { content: Array<{ text: string }>; isError?: boolean };
      assert.equal(Boolean(result.isError), false);
      return JSON.parse(result.content[0]!.text);
    };
    const mcpProjects = (await call("list_projects", {})) as { projects: Array<{ platformEnabled: boolean }> };
    assert.equal(mcpProjects.projects[0]?.platformEnabled, false);
    const mcpNone = (await call("create_task", { projectId: project, title: "MCP without platform" })) as {
      task: { id: string; platform: string | null; version: number };
    };
    assert.equal(mcpNone.task.platform, null);
    const mcpPlatform = (await call("create_task", {
      projectId: project,
      title: "MCP with platform",
      platform: "mobile",
    })) as { task: { id: string; platform: string | null; version: number } };
    assert.equal(mcpPlatform.task.platform, "mobile");

    await setEnabled(true);
    assert.equal((await getBoard(db, project, "ada"))?.project.platformEnabled, true);
    assert.equal(await platformOf(withPlatform.value), "web");

    assert.equal((await updateTask(db, project, "ada", withPlatform.value, { title: "Cleared", platform: "" })).ok, true);
    assert.equal(await platformOf(withPlatform.value), null);
    current = await getTask(db, project, "ada", mcpPlatform.task.id);
    assert.ok(current.ok);
    const cleared = await patchTask(
      db,
      project,
      "ada",
      current.value.id,
      { platform: null },
      { expectedVersion: current.value.version },
    );
    assert.ok(cleared.ok);
    assert.equal(cleared.value.platform, null);
  } finally {
    await db.close();
  }
});

test("migrating existing projects enables Platform once and keeps later choices", async () => {
  const { db, projectOf } = await fixture();
  try {
    const existing = await projectOf("ada", "Existing board");
    const task = await createTask(db, existing, "ada", { title: "Existing task", platform: "web" });
    assert.ok(task.ok);
    await db.run("ALTER TABLE projects DROP COLUMN platform_enabled");
    const name = await db.get<{ name: string }>("SELECT DATABASE() AS name");
    assert.ok(name);
    const url = process.env.DATABASE_URL?.trim() ? new URL(process.env.DATABASE_URL.trim()) : null;
    const pool = mysql.createPool({
      host: url?.hostname ?? "127.0.0.1",
      port: url ? Number(url.port || 3306) : 3308,
      user: process.env.MARIADB_ADMIN_USER ?? "root",
      password: process.env.MARIADB_ADMIN_PASSWORD ?? "root",
      database: name.name,
      connectionLimit: 1,
    });
    try {
      await ensureSchema(pool);
      const migrated = await getBoard(db, existing, "ada");
      assert.equal(migrated?.project.platformEnabled, true);
      assert.equal(migrated?.tasks[0]?.platform, "web");

      const fresh = await projectOf("ada", "New board");
      assert.equal((await getBoard(db, fresh, "ada"))?.project.platformEnabled, false);

      await ensureSchema(pool);
      assert.equal((await getBoard(db, existing, "ada"))?.project.platformEnabled, true);
      assert.equal((await getBoard(db, fresh, "ada"))?.project.platformEnabled, false);

      assert.equal(
        (await updateProject(db, existing, "ada", { title: "Existing board", publicRead: false, platformEnabled: false })).ok,
        true,
      );
      await ensureSchema(pool);
      assert.equal((await getBoard(db, existing, "ada"))?.project.platformEnabled, false);
    } finally {
      await pool.end();
    }
  } finally {
    await db.close();
  }
});
