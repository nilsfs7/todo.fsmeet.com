import assert from "node:assert/strict";
import test from "node:test";
import {
  checkUsername,
  isReservedUsername,
  canCreateProject,
  canDeleteTask,
  canManageProjectAs,
  isAgentId,
  formatDeadline,
  isClaimActive,
  isDeadline,
  isDeadlineDueToday,
  isDeadlineOverdue,
  isValidUsername,
  applyColumnOrder,
  categorySuggestions,
  filtersAreActive,
  isYoungerThan,
  normalizeCategory,
  reorderTasks,
  resolveRole,
  taskMatchesFilter,
  timestampsAfterMove,
  type BoardTask,
} from "./domain";

const NOW = "2026-10-31T12:00:00.000Z";
const NOW_MS = Date.parse(NOW);

function task(partial: Partial<BoardTask> & Pick<BoardTask, "id" | "column" | "position">): BoardTask {
  return {
    startedAt: null,
    completedAt: null,
    ...partial,
  };
}

test("a new move into In Progress sets the start time once", () => {
  const first = timestampsAfterMove({ startedAt: null, completedAt: null }, "in_progress", NOW);
  assert.equal(first.startedAt, NOW);
  assert.equal(first.completedAt, null);

  const again = timestampsAfterMove(
    { startedAt: "2026-10-01T00:00:00.000Z", completedAt: null },
    "in_progress",
    NOW,
  );
  assert.equal(again.startedAt, "2026-10-01T00:00:00.000Z");
});

test("Done sets completion and leaving Done clears it", () => {
  const done = timestampsAfterMove(
    { startedAt: "2026-10-01T00:00:00.000Z", completedAt: null },
    "done",
    NOW,
  );
  assert.equal(done.completedAt, NOW);
  assert.equal(done.startedAt, "2026-10-01T00:00:00.000Z");

  const back = timestampsAfterMove(done, "backlog", "2026-11-01T00:00:00.000Z");
  assert.equal(back.completedAt, null);
  assert.equal(back.startedAt, "2026-10-01T00:00:00.000Z");
});

test("moving straight to Done does not invent a start time", () => {
  const done = timestampsAfterMove({ startedAt: null, completedAt: null }, "done", NOW);
  assert.equal(done.startedAt, null);
  assert.equal(done.completedAt, NOW);
});

test("reorder within a column changes priority and keeps timestamps", () => {
  const tasks = [
    task({ id: "a", column: "backlog", position: 0, startedAt: "keep" }),
    task({ id: "b", column: "backlog", position: 1 }),
    task({ id: "c", column: "backlog", position: 2 }),
  ];
  const next = reorderTasks(tasks, "a", "c", NOW);
  assert.ok(next);
  const backlog = next.filter((item) => item.column === "backlog").sort((a, b) => a.position - b.position);
  assert.deepEqual(
    backlog.map((item) => item.id),
    ["b", "c", "a"],
  );
  assert.equal(backlog.find((item) => item.id === "a")?.startedAt, "keep");
});

test("moving across columns updates the automatic timestamps", () => {
  const tasks = [
    task({ id: "a", column: "backlog", position: 0 }),
    task({ id: "b", column: "in_progress", position: 0 }),
  ];
  const next = reorderTasks(tasks, "a", "column:in_progress", NOW);
  assert.ok(next);
  const moved = next.find((item) => item.id === "a");
  assert.equal(moved?.column, "in_progress");
  assert.equal(moved?.startedAt, NOW);
  assert.equal(moved?.position, 1);
});

test("saved column order is a full permutation and stamps first entry into In Progress", () => {
  const tasks = [
    task({ id: "a", column: "backlog", position: 0 }),
    task({ id: "b", column: "backlog", position: 1 }),
  ];
  const next = applyColumnOrder(
    tasks,
    { backlog: ["b"], in_progress: ["a"], done: [] },
    NOW,
  );
  const moved = next.find((item) => item.id === "a");
  assert.equal(moved?.column, "in_progress");
  assert.equal(moved?.startedAt, NOW);
  assert.equal(next.find((item) => item.id === "b")?.position, 0);
});

test("a deadline is a real calendar day", () => {
  assert.equal(isDeadline("2026-12-22"), true);
  assert.equal(isDeadline("2024-02-29"), true);
  assert.equal(isDeadline("2025-02-29"), false);
  assert.equal(isDeadline("2026-13-01"), false);
  assert.equal(isDeadline("22-12-2026"), false);
  assert.equal(formatDeadline("2026-12-22"), "22 Dec 2026");
  const todayNoon = new Date(2026, 11, 27, 12).getTime();
  assert.equal(isDeadlineOverdue("2026-12-26", todayNoon), true);
  assert.equal(isDeadlineOverdue("2026-12-27", todayNoon), false);
  assert.equal(isDeadlineOverdue("2026-12-28", todayNoon), false);
  assert.equal(isDeadlineOverdue(null, todayNoon), false);
  assert.equal(isDeadlineDueToday("2026-12-27", todayNoon), true);
  assert.equal(isDeadlineDueToday("2026-12-26", todayNoon), false);
  assert.equal(isDeadlineDueToday("2026-12-28", todayNoon), false);
});

test("category suggestions are the names still in use", () => {
  assert.deepEqual(categorySuggestions(["Bug", " Bug ", "", null, "Idea"]), ["Bug", "Idea"]);
  assert.equal(normalizeCategory("  only   once  "), "only once");
});

test("filters combine and younger-than is strict", () => {
  const sample = {
    category: "Bug",
    creatorId: "ada",
    assigneeId: "nils",
    platform: "web",
    createdAt: "2026-10-30T12:00:00.000Z",
  };
  assert.equal(
    taskMatchesFilter(
      sample,
      { category: "Bug", creatorId: "ada", assigneeId: "nils", platform: "web", youngerThanDays: 2 },
      NOW_MS,
    ),
    true,
  );
  assert.equal(taskMatchesFilter(sample, { assigneeId: "ada" }, NOW_MS), false);
  assert.equal(taskMatchesFilter({ ...sample, assigneeId: null }, { assigneeId: "nils" }, NOW_MS), false);
  assert.equal(taskMatchesFilter(sample, { category: "Idea" }, NOW_MS), false);
  assert.equal(taskMatchesFilter(sample, { platform: "mobile" }, NOW_MS), false);
  assert.equal(taskMatchesFilter({ ...sample, platform: null }, { platform: "web" }, NOW_MS), false);
  assert.equal(isYoungerThan(sample.createdAt, 1, NOW_MS), false);
  assert.equal(filtersAreActive({}), false);
  assert.equal(filtersAreActive({ youngerThanDays: 3 }), true);
  assert.equal(filtersAreActive({ assigneeId: "nils" }), true);
  assert.equal(filtersAreActive({ platform: "mobile" }), true);
});

test("access is owner, invite, public read, or none", () => {
  assert.equal(resolveRole({ userId: "a", ownerId: "a", memberRole: null, publicRead: false }), "owner");
  assert.equal(resolveRole({ userId: "b", ownerId: "a", memberRole: "edit", publicRead: false }), "edit");
  assert.equal(resolveRole({ userId: "c", ownerId: "a", memberRole: null, publicRead: true }), "read");
  assert.equal(resolveRole({ userId: "d", ownerId: "a", memberRole: null, publicRead: false }), null);
});

test("isValidUsername follows the FSMeet backend pattern", () => {
  for (const ok of ["nils", "nils_fs7", "a.b", "agenta", "x1", "_a"]) assert.equal(isValidUsername(ok), true, ok);
  for (const bad of ["", "123", "_.", "Nils", "nils-fs", "nils fs", "agent:1", "ä"]) assert.equal(isValidUsername(bad), false, bad);
  assert.equal(isValidUsername("a".repeat(81)), false);
});

test("isReservedUsername blocks only the agent_ prefix", () => {
  assert.equal(isReservedUsername("agent_123"), true);
  assert.equal(isReservedUsername("agent_"), true);
  assert.equal(isReservedUsername("agenta"), false);
  assert.equal(isReservedUsername("agent"), false);
  assert.equal(isReservedUsername("my_agent_1"), false);
});

test("checkUsername normalizes and explains failures", () => {
  assert.deepEqual(checkUsername("  Nils_FS7 "), { ok: true, username: "nils_fs7" });
  assert.equal(checkUsername("   ").ok, false);
  assert.equal(checkUsername("nils-fs").ok, false);
  assert.equal(checkUsername("Agent_abc").ok, false);
  assert.equal(checkUsername("agenta").ok, true);
});

test("agent permission rules prevent owner, delete, and public-read bypass", () => {
  const agentId = "agent_1234567890abcdef";
  assert.equal(isAgentId(agentId), true);
  assert.equal(isAgentId("agenta"), false);

  assert.equal(resolveRole({ userId: agentId, ownerId: agentId, memberRole: null, publicRead: true }), null);
  assert.equal(resolveRole({ userId: agentId, ownerId: "ada", memberRole: "edit", publicRead: false }), "edit");
  assert.equal(resolveRole({ userId: agentId, ownerId: "ada", memberRole: "read", publicRead: true }), "read");
  assert.equal(resolveRole({ userId: agentId, ownerId: "ada", memberRole: null, publicRead: true }), null);

  assert.equal(canDeleteTask("edit", "ada"), true);
  assert.equal(canDeleteTask("edit", agentId), false);
  assert.equal(canManageProjectAs("owner", "ada"), true);
  assert.equal(canManageProjectAs("owner", agentId), false);
  assert.equal(canCreateProject("ada"), true);
  assert.equal(canCreateProject(agentId), false);
});

test("isClaimActive checks expiry against current timestamp", () => {
  const now = Date.parse("2026-12-20T18:00:00.000Z");
  assert.equal(
    isClaimActive({ claimedBy: "agent_1", claimExpiresAt: "2026-12-20T18:30:00.000Z" }, now),
    true,
  );
  assert.equal(
    isClaimActive({ claimedBy: "agent_1", claimExpiresAt: "2026-12-20T18:00:00.000Z" }, now),
    false,
  );
  assert.equal(isClaimActive({ claimedBy: null, claimExpiresAt: "2026-12-20T18:30:00.000Z" }, now), false);
});
