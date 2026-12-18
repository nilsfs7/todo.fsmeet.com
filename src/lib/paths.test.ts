import assert from "node:assert/strict";
import test from "node:test";
import { projectHref, taskHref, taskIdFromPath } from "./paths";
import { sanitizeReturnTo } from "./site";

test("task links stay on the project and round-trip through the path", () => {
  assert.equal(projectHref("proj-1"), "/projects/proj-1");
  assert.equal(taskHref("proj-1", "task-9"), "/projects/proj-1/tasks/task-9");
  assert.equal(taskIdFromPath("/projects/proj-1/tasks/task-9", "proj-1"), "task-9");
  assert.equal(taskIdFromPath("/projects/proj-1", "proj-1"), null);
  assert.equal(taskIdFromPath("/projects/other/tasks/task-9", "proj-1"), null);
  assert.equal(taskIdFromPath("/projects/proj-1/tasks/task-9/extra", "proj-1"), null);
});

test("login can return to a shared task url", () => {
  assert.equal(sanitizeReturnTo("/projects/proj-1/tasks/task-9"), "/projects/proj-1/tasks/task-9");
  assert.equal(sanitizeReturnTo("/projects/proj-1/tasks/task-9?from=share"), "/projects/proj-1/tasks/task-9?from=share");
});
