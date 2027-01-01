import { randomUUID } from "node:crypto";
import {
  generateAgentId,
  generateAgentToken,
  hashAgentToken,
  isAgentTokenFormat,
} from "./agent-auth";
import type { Sql, SqlValue } from "./db";
import {
  AGENT_PREFIX,
  applyColumnOrder,
  canComment,
  canCreateProject,
  canDeleteTask,
  canEditTasks,
  canManageProjectAs,
  canView,
  categorySuggestions,
  checkUsername,
  COLUMNS,
  DEFAULT_CLAIM_LEASE_MINUTES,
  isAgentId,
  isClaimActive,
  isColumn,
  isDeadline,
  isEffort,
  isPlatform,
  LIMITS,
  MAX_CLAIM_LEASE_MINUTES,
  MIN_CLAIM_LEASE_MINUTES,
  normalizeCategory,
  resolveRole,
  type ColumnId,
  type Effort,
  type Platform,
  type Role,
} from "./domain";
import type { DirectoryPerson } from "./directory";
import type {
  ActivityAction,
  ActivityView,
  AgentView,
  AssigneeInput,
  AuthenticatedAgent,
  CommentView,
  MemberView,
  OwnedAgentSummary,
  ProjectListItem,
  ProjectView,
  TaskInput,
  TaskPatchInput,
  TaskView,
} from "./types";

export type ErrorCode = "unauthorized" | "forbidden" | "not_found" | "conflict" | "validation";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; code?: ErrorCode; current?: TaskView };

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail(error: string, code: ErrorCode = "validation", current?: TaskView): Result<never> {
  return current ? { ok: false, error, code, current } : { ok: false, error, code };
}

type UserRow = {
  id: string;
  username: string;
  display_name: string | null;
  email: string | null;
  picture: string | null;
  created_at: string;
};

type ProjectRow = {
  id: string;
  title: string;
  description: string | null;
  owner_id: string;
  public_read: number;
  platform_enabled: number;
  created_at: string;
  owner_name: string;
};

type TaskRow = {
  id: string;
  project_id: string;
  creator_id: string;
  title: string;
  description: string | null;
  effort: Effort | null;
  platform: Platform | null;
  category: string | null;
  deadline: string | null;
  column_name: ColumnId;
  position: number;
  version: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  assignee_id: string | null;
  claimed_by: string | null;
  claim_expires_at: string | null;
  creator_name: string;
  assignee_name: string | null;
  claimed_by_name: string | null;
};

type CommentRow = {
  id: string;
  task_id: string;
  author_id: string;
  body: string;
  created_at: string;
  updated_at: string | null;
  author_name: string;
};

type AgentRow = {
  id: string;
  name: string;
  owner_id: string;
  token_hash: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

type ActivityRow = {
  id: string;
  project_id: string;
  task_id: string | null;
  actor_id: string;
  actor_name: string;
  action: ActivityAction;
  details: string | null;
  created_at: string;
};

export function nowIso(): string {
  return new Date().toISOString();
}

function personName(displayName: string | null, username: string): string {
  return displayName?.trim() || username;
}

function cleanText(value: string | null | undefined, max: number): string {
  return (value ?? "").trim().slice(0, max);
}

function optionalText(value: string | null | undefined, max: number): string | null {
  const text = cleanText(value, max);
  return text || null;
}

async function logActivity(
  db: Sql,
  input: {
    projectId: string;
    taskId: string | null;
    actorId: string;
    action: ActivityAction;
    details?: Record<string, unknown> | null;
    createdAt?: string;
  },
): Promise<void> {
  await db.run(
    `INSERT INTO task_activity (id, project_id, task_id, actor_id, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      randomUUID(),
      input.projectId,
      input.taskId,
      input.actorId,
      input.action,
      input.details ? JSON.stringify(input.details) : null,
      input.createdAt ?? nowIso(),
    ],
  );
}

export async function upsertUser(
  db: Sql,
  input: {
    id: string;
    username: string;
    displayName?: string | null;
    email?: string | null;
    picture?: string | null;
  },
): Promise<void> {
  const createdAt = nowIso();
  await db.run(
    `INSERT INTO users (id, username, display_name, email, picture, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       username = VALUES(username),
       display_name = VALUES(display_name),
       email = VALUES(email),
       picture = VALUES(picture)`,
    [
      input.id,
      input.username,
      input.displayName ?? null,
      input.email ?? null,
      input.picture ?? null,
      createdAt,
    ],
  );
}

async function ensureUser(db: Sql, username: string): Promise<Result<UserRow>> {
  const checked = checkUsername(username);
  if (!checked.ok) return fail(checked.error, "validation");
  const name = checked.username;
  const existing = await db.get<UserRow>("SELECT * FROM users WHERE id = ? OR username = ?", [name, name]);
  if (existing) return ok(existing);
  await upsertUser(db, { id: name, username: name, displayName: null });
  const created = await db.get<UserRow>("SELECT * FROM users WHERE id = ?", [name]);
  if (!created) return fail("Enter a FSMeet username.", "validation");
  return ok(created);
}

type AccessRow = {
  project: ProjectRow;
  role: Role;
};

async function loadAccess(db: Sql, projectId: string, userId: string): Promise<AccessRow | null> {
  const project = await db.get<ProjectRow>(
    `SELECT p.*, COALESCE(NULLIF(owner.display_name, ''), owner.username) AS owner_name
     FROM projects p
     JOIN users owner ON owner.id = p.owner_id
     WHERE p.id = ?`,
    [projectId],
  );
  if (!project) return null;
  const membership = await db.get<{ role: "read" | "edit" }>(
    "SELECT role FROM memberships WHERE project_id = ? AND user_id = ?",
    [projectId, userId],
  );
  const role = resolveRole({
    userId,
    ownerId: project.owner_id,
    memberRole: membership?.role ?? null,
    publicRead: Boolean(project.public_read),
  });
  if (!role || !canView(role)) return null;
  return { project, role };
}

function toProject(row: ProjectRow): ProjectView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    createdAt: row.created_at,
    publicRead: Boolean(row.public_read),
    platformEnabled: Boolean(row.platform_enabled),
    ownerId: row.owner_id,
    ownerName: row.owner_name,
  };
}

export async function listVisibleProjects(
  db: Sql,
  userId: string,
): Promise<{ owned: ProjectListItem[]; shared: ProjectListItem[]; publicBoards: ProjectListItem[] }> {
  const sharedRows = await db.all<ProjectRow & { member_role: "read" | "edit" }>(
    `SELECT p.*, m.role AS member_role,
            COALESCE(NULLIF(owner.display_name, ''), owner.username) AS owner_name
     FROM projects p
     JOIN memberships m ON m.project_id = p.id
     JOIN users owner ON owner.id = p.owner_id
     WHERE m.user_id = ? AND p.owner_id != ?
     ORDER BY p.created_at DESC`,
    [userId, userId],
  );

  if (isAgentId(userId)) {
    return {
      owned: [],
      shared: sharedRows.map((row) => ({ ...toProject(row), role: row.member_role })),
      publicBoards: [],
    };
  }

  const ownedRows = await db.all<ProjectRow>(
    `SELECT p.*, COALESCE(NULLIF(owner.display_name, ''), owner.username) AS owner_name
     FROM projects p
     JOIN users owner ON owner.id = p.owner_id
     WHERE p.owner_id = ?
     ORDER BY p.created_at DESC`,
    [userId],
  );

  const publicRows = await db.all<ProjectRow>(
    `SELECT p.*, COALESCE(NULLIF(owner.display_name, ''), owner.username) AS owner_name
     FROM projects p
     JOIN users owner ON owner.id = p.owner_id
     WHERE p.public_read = 1
       AND p.owner_id != ?
       AND NOT EXISTS (
         SELECT 1 FROM memberships m WHERE m.project_id = p.id AND m.user_id = ?
       )
     ORDER BY p.created_at DESC`,
    [userId, userId],
  );

  return {
    owned: ownedRows.map((row) => ({ ...toProject(row), role: "owner" as const })),
    shared: sharedRows.map((row) => ({ ...toProject(row), role: row.member_role })),
    publicBoards: publicRows.map((row) => ({ ...toProject(row), role: "read" as const })),
  };
}

export async function createProject(
  db: Sql,
  userId: string,
  input: { title: string; description?: string | null },
): Promise<Result<string>> {
  if (!canCreateProject(userId)) return fail("Agents cannot create projects.", "forbidden");
  const title = cleanText(input.title, LIMITS.title);
  if (!title) return fail("Title is required.", "validation");
  const id = randomUUID();
  await db.run(
    `INSERT INTO projects (id, title, description, owner_id, public_read, platform_enabled, created_at)
     VALUES (?, ?, ?, ?, 0, 0, ?)`,
    [id, title, optionalText(input.description, LIMITS.description), userId, nowIso()],
  );
  return ok(id);
}

export async function updateProject(
  db: Sql,
  projectId: string,
  userId: string,
  input: { title: string; description?: string | null; publicRead: boolean; platformEnabled?: boolean },
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, userId)) {
    return fail("Only the owner can change project settings.", "forbidden");
  }
  const title = cleanText(input.title, LIMITS.title);
  if (!title) return fail("Title is required.", "validation");
  const fields = ["title = ?", "description = ?", "public_read = ?"];
  const values: SqlValue[] = [title, optionalText(input.description, LIMITS.description), input.publicRead ? 1 : 0];
  if (input.platformEnabled !== undefined) {
    fields.push("platform_enabled = ?");
    values.push(input.platformEnabled ? 1 : 0);
  }
  await db.run("UPDATE projects SET " + fields.join(", ") + " WHERE id = ?", [...values, projectId]);
  return ok(undefined);
}

export async function deleteProject(db: Sql, projectId: string, userId: string): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, userId)) {
    return fail("Only the owner can delete a project.", "forbidden");
  }
  await db.run("DELETE FROM projects WHERE id = ?", [projectId]);
  return ok(undefined);
}

export async function listMembers(db: Sql, projectId: string, userId: string): Promise<Result<MemberView[]>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, userId)) {
    return fail("Only the owner can manage invites.", "forbidden");
  }
  const rows = await db.all<{
    user_id: string;
    username: string;
    display_name: string | null;
    role: "read" | "edit";
  }>(
    `SELECT u.id AS user_id, u.username, u.display_name, m.role
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.project_id = ? AND u.id NOT LIKE ?
     ORDER BY u.username`,
    [projectId, `${AGENT_PREFIX}%`],
  );
  return ok(
    rows.map((row) => ({
      userId: row.user_id,
      username: row.username,
      displayName: personName(row.display_name, row.username),
      role: row.role,
    })),
  );
}

export async function inviteMember(
  db: Sql,
  projectId: string,
  actorId: string,
  username: string,
  role: string,
  profile?: { displayName?: string | null; picture?: string | null },
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, actorId)) {
    return fail("Only the owner can invite people.", "forbidden");
  }
  if (role !== "read" && role !== "edit") return fail("Choose read or edit access.", "validation");
  const user = await ensureUser(db, username);
  if (!user.ok) return user;
  if (profile) {
    await db.run("UPDATE users SET display_name = COALESCE(?, display_name), picture = COALESCE(?, picture) WHERE id = ?", [
      profile.displayName ?? null,
      profile.picture ?? null,
      user.value.id,
    ]);
  }
  if (user.value.id === access.project.owner_id) {
    return fail("That user already owns this project.", "validation");
  }
  const existing = await db.get<{ role: string }>(
    "SELECT role FROM memberships WHERE project_id = ? AND user_id = ?",
    [projectId, user.value.id],
  );
  if (existing) {
    return fail("This user is already on the project. Change their access below.", "conflict");
  }
  await db.run("INSERT INTO memberships (project_id, user_id, role, created_at) VALUES (?, ?, ?, ?)", [
    projectId,
    user.value.id,
    role,
    nowIso(),
  ]);
  return ok(undefined);
}

export async function updateMemberRole(
  db: Sql,
  projectId: string,
  actorId: string,
  memberId: string,
  role: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, actorId)) {
    return fail("Only the owner can change access.", "forbidden");
  }
  if (role !== "read" && role !== "edit") return fail("Choose read or edit access.", "validation");
  const result = await db.run("UPDATE memberships SET role = ? WHERE project_id = ? AND user_id = ?", [
    role,
    projectId,
    memberId,
  ]);
  if (result.changes === 0) {
    const existing = await db.get("SELECT user_id FROM memberships WHERE project_id = ? AND user_id = ?", [
      projectId,
      memberId,
    ]);
    if (!existing) return fail("That person is not on the project.", "not_found");
  }
  return ok(undefined);
}

export async function removeMember(
  db: Sql,
  projectId: string,
  actorId: string,
  memberId: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, actorId)) {
    return fail("Only the owner can remove people.", "forbidden");
  }
  await db.run("DELETE FROM memberships WHERE project_id = ? AND user_id = ?", [projectId, memberId]);
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export async function createAgent(
  db: Sql,
  projectId: string,
  ownerId: string,
  input: { name: string; role: string },
): Promise<Result<{ agent: AgentView; token: string }>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can create agents.", "forbidden");
  }
  const name = cleanText(input.name, LIMITS.title);
  if (!name) return fail("Agent name is required.", "validation");
  if (input.role !== "read" && input.role !== "edit") {
    return fail("Choose read or edit access.", "validation");
  }

  const agentId = generateAgentId();
  const token = generateAgentToken();
  const tokenHash = hashAgentToken(token);
  const createdAt = nowIso();
  const role = input.role;

  await db.transaction(async () => {
    await db.run(
      `INSERT INTO users (id, username, display_name, email, picture, created_at)
       VALUES (?, ?, ?, NULL, NULL, ?)`,
      [agentId, agentId, name, createdAt],
    );
    await db.run(
      `INSERT INTO agents (id, name, owner_id, token_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, NULL, NULL)`,
      [agentId, name, ownerId, tokenHash, createdAt],
    );
    await db.run(
      `INSERT INTO memberships (project_id, user_id, role, created_at)
       VALUES (?, ?, ?, ?)`,
      [projectId, agentId, role, createdAt],
    );
  });

  return ok({
    agent: {
      id: agentId,
      name,
      ownerId,
      role,
      createdAt,
      lastUsedAt: null,
      revokedAt: null,
    },
    token,
  });
}

export async function listProjectAgents(
  db: Sql,
  projectId: string,
  actorId: string,
): Promise<Result<AgentView[]>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, actorId)) {
    return fail("Only the owner can manage agents.", "forbidden");
  }
  const rows = await db.all<AgentRow & { role: "read" | "edit" }>(
    `SELECT a.*, m.role
     FROM memberships m
     JOIN agents a ON a.id = m.user_id
     WHERE m.project_id = ?
     ORDER BY a.revoked_at IS NOT NULL ASC, a.created_at DESC`,
    [projectId],
  );
  return ok(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      ownerId: row.owner_id,
      role: row.role,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      revokedAt: row.revoked_at,
    })),
  );
}

export async function listAssignableAgents(
  db: Sql,
  projectId: string,
  userId: string,
): Promise<DirectoryPerson[]> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return [];
  const rows = await db.all<{ id: string; name: string }>(
    `SELECT a.id, a.name
     FROM memberships m
     JOIN agents a ON a.id = m.user_id
     WHERE m.project_id = ? AND a.revoked_at IS NULL
     ORDER BY a.name ASC`,
    [projectId],
  );
  return rows.map((row) => ({
    id: row.id,
    username: row.id,
    name: row.name,
    picture: null,
    isAgent: true,
  }));
}

export async function listAssignablePeople(
  db: Sql,
  projectId: string,
  userId: string,
  directory: DirectoryPerson[] = [],
): Promise<DirectoryPerson[]> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return [];

  const people = new Map<string, DirectoryPerson>();
  const add = (person: DirectoryPerson) => {
    if (!people.has(person.id)) people.set(person.id, person);
  };

  add({
    id: access.project.owner_id,
    username: access.project.owner_id,
    name: access.project.owner_name,
    picture: null,
  });

  const members = await db.all<{ id: string; username: string; display_name: string | null; picture: string | null }>(
    `SELECT u.id, u.username, u.display_name, u.picture
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.project_id = ? AND u.id NOT LIKE ?
     ORDER BY u.username`,
    [projectId, `${AGENT_PREFIX}%`],
  );
  for (const member of members) {
    add({
      id: member.id,
      username: member.username,
      name: personName(member.display_name, member.username),
      picture: member.picture,
    });
  }

  if (access.project.public_read) {
    for (const person of directory) {
      if (person.isAgent || isAgentId(person.id)) continue;
      people.set(person.id, person);
    }
  }

  for (const agent of await listAssignableAgents(db, projectId, userId)) {
    add(agent);
  }

  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
}

export async function listOwnerAgentsNotInProject(
  db: Sql,
  projectId: string,
  ownerId: string,
): Promise<Result<OwnedAgentSummary[]>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can manage agents.", "forbidden");
  }
  const rows = await db.all<{
    id: string;
    name: string;
    created_at: string;
    last_used_at: string | null;
  }>(
    `SELECT a.id, a.name, a.created_at, a.last_used_at
     FROM agents a
     WHERE a.owner_id = ?
       AND a.revoked_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM memberships m WHERE m.project_id = ? AND m.user_id = a.id
       )
     ORDER BY a.name ASC`,
    [ownerId, projectId],
  );
  return ok(
    rows.map((row) => ({
      id: row.id,
      name: row.name,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    })),
  );
}

export async function addExistingAgentToProject(
  db: Sql,
  projectId: string,
  ownerId: string,
  agentId: string,
  role: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can add agents.", "forbidden");
  }
  if (role !== "read" && role !== "edit") return fail("Choose read or edit access.", "validation");
  const agent = await db.get<AgentRow>("SELECT * FROM agents WHERE id = ?", [agentId]);
  if (!agent || agent.owner_id !== ownerId) return fail("Agent not found.", "not_found");
  if (agent.revoked_at) return fail("This agent has been revoked.", "validation");
  const existing = await db.get("SELECT user_id FROM memberships WHERE project_id = ? AND user_id = ?", [
    projectId,
    agentId,
  ]);
  if (existing) return fail("This agent is already on the project.", "conflict");
  await db.run("INSERT INTO memberships (project_id, user_id, role, created_at) VALUES (?, ?, ?, ?)", [
    projectId,
    agentId,
    role,
    nowIso(),
  ]);
  return ok(undefined);
}

export async function updateProjectAgentRole(
  db: Sql,
  projectId: string,
  ownerId: string,
  agentId: string,
  role: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can change agent access.", "forbidden");
  }
  if (!isAgentId(agentId)) return fail("Agent not found.", "not_found");
  if (role !== "read" && role !== "edit") return fail("Choose read or edit access.", "validation");
  const result = await db.run("UPDATE memberships SET role = ? WHERE project_id = ? AND user_id = ?", [
    role,
    projectId,
    agentId,
  ]);
  if (result.changes === 0) {
    const existing = await db.get("SELECT user_id FROM memberships WHERE project_id = ? AND user_id = ?", [
      projectId,
      agentId,
    ]);
    if (!existing) return fail("Agent is not on this project.", "not_found");
  }
  return ok(undefined);
}

export async function removeAgentFromProject(
  db: Sql,
  projectId: string,
  ownerId: string,
  agentId: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can remove agents.", "forbidden");
  }
  if (!isAgentId(agentId)) return fail("Agent not found.", "not_found");
  await db.run("DELETE FROM memberships WHERE project_id = ? AND user_id = ?", [projectId, agentId]);
  return ok(undefined);
}

export async function regenerateAgentToken(
  db: Sql,
  projectId: string,
  ownerId: string,
  agentId: string,
): Promise<Result<{ token: string }>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can regenerate agent tokens.", "forbidden");
  }
  const agent = await db.get<AgentRow>("SELECT * FROM agents WHERE id = ?", [agentId]);
  if (!agent || agent.owner_id !== ownerId) return fail("Agent not found.", "not_found");
  if (agent.revoked_at) return fail("Revoked agents cannot be regenerated.", "validation");

  const token = generateAgentToken();
  const tokenHash = hashAgentToken(token);
  await db.run("UPDATE agents SET token_hash = ? WHERE id = ?", [tokenHash, agentId]);
  return ok({ token });
}

export async function revokeAgent(
  db: Sql,
  projectId: string,
  ownerId: string,
  agentId: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, ownerId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canManageProjectAs(access.role, ownerId)) {
    return fail("Only the owner can revoke agents.", "forbidden");
  }
  const agent = await db.get<AgentRow>("SELECT * FROM agents WHERE id = ?", [agentId]);
  if (!agent || agent.owner_id !== ownerId) return fail("Agent not found.", "not_found");
  if (!agent.revoked_at) {
    await db.run("UPDATE agents SET revoked_at = ? WHERE id = ?", [nowIso(), agentId]);
  }
  return ok(undefined);
}

export async function authenticateAgentToken(
  db: Sql,
  token: string,
  now = nowIso(),
): Promise<AuthenticatedAgent | null> {
  if (!isAgentTokenFormat(token)) return null;
  const tokenHash = hashAgentToken(token);
  const agent = await db.get<AgentRow>(
    "SELECT * FROM agents WHERE token_hash = ? AND revoked_at IS NULL",
    [tokenHash],
  );
  if (!agent) return null;
  await db.run("UPDATE agents SET last_used_at = ? WHERE id = ?", [now, agent.id]);
  return {
    id: agent.id,
    name: agent.name,
    ownerId: agent.owner_id,
    createdAt: agent.created_at,
    lastUsedAt: now,
  };
}

// ---------------------------------------------------------------------------
// Tasks & Comments
// ---------------------------------------------------------------------------

const TASK_SELECT = `SELECT t.*,
            COALESCE(NULLIF(u.display_name, ''), u.username) AS creator_name,
            COALESCE(NULLIF(a.display_name, ''), a.username) AS assignee_name,
            COALESCE(NULLIF(cl.display_name, ''), cl.username) AS claimed_by_name
     FROM tasks t
     JOIN users u ON u.id = t.creator_id
     LEFT JOIN users a ON a.id = t.assignee_id
     LEFT JOIN users cl ON cl.id = t.claimed_by`;

function loadTaskRows(db: Sql, projectId: string): Promise<TaskRow[]> {
  return db.all<TaskRow>(
    `${TASK_SELECT}
     WHERE t.project_id = ?
     ORDER BY t.position ASC, t.created_at ASC`,
    [projectId],
  );
}

function loadTaskRow(db: Sql, projectId: string, taskId: string): Promise<TaskRow | undefined> {
  return db.get<TaskRow>(
    `${TASK_SELECT}
     WHERE t.project_id = ? AND t.id = ?`,
    [projectId, taskId],
  );
}

function loadCommentRows(db: Sql, projectId: string): Promise<CommentRow[]> {
  return db.all<CommentRow>(
    `SELECT c.*, COALESCE(NULLIF(u.display_name, ''), u.username) AS author_name
     FROM comments c
     JOIN tasks t ON t.id = c.task_id
     JOIN users u ON u.id = c.author_id
     WHERE t.project_id = ?
     ORDER BY c.created_at ASC`,
    [projectId],
  );
}

function loadTaskCommentRows(db: Sql, taskId: string): Promise<CommentRow[]> {
  return db.all<CommentRow>(
    `SELECT c.*, COALESCE(NULLIF(u.display_name, ''), u.username) AS author_name
     FROM comments c
     JOIN users u ON u.id = c.author_id
     WHERE c.task_id = ?
     ORDER BY c.created_at ASC`,
    [taskId],
  );
}

function toComment(row: CommentRow): CommentView {
  return {
    id: row.id,
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    authorId: row.author_id,
    authorName: row.author_name,
  };
}

function toTask(row: TaskRow, comments: CommentView[]): TaskView {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    effort: row.effort,
    platform: row.platform,
    category: row.category,
    deadline: row.deadline,
    column: row.column_name,
    position: Number(row.position),
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    creatorId: row.creator_id,
    creatorName: row.creator_name,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_id ? row.assignee_name : null,
    claimedBy: row.claimed_by,
    claimedByName: row.claimed_by ? row.claimed_by_name : null,
    claimExpiresAt: row.claim_expires_at,
    comments,
  };
}

async function loadTaskView(db: Sql, projectId: string, taskId: string): Promise<TaskView | null> {
  const row = await loadTaskRow(db, projectId, taskId);
  if (!row) return null;
  const comments = (await loadTaskCommentRows(db, taskId)).map(toComment);
  return toTask(row, comments);
}

async function rememberAssignee(
  db: Sql,
  projectId: string,
  assignee: AssigneeInput,
  currentAssigneeId?: string | null,
): Promise<Result<string>> {
  const id = cleanText(assignee.id, LIMITS.username);
  const username = cleanText(assignee.username, LIMITS.username);
  if (!id || id !== username) return fail("Choose a person.", "validation");
  if (isAgentId(id)) {
    const member = await db.get<{ id: string }>(
      `SELECT a.id
       FROM memberships m
       JOIN agents a ON a.id = m.user_id
       WHERE m.project_id = ? AND a.id = ? AND a.revoked_at IS NULL`,
      [projectId, id],
    );
    if (!member) return fail("That agent is not active on this project.", "validation");
    return ok(id);
  }
  const checked = checkUsername(id);
  if (!checked.ok) return fail(checked.error, "validation");
  if (checked.username !== currentAssigneeId) {
    const access = await loadAccess(db, projectId, checked.username);
    if (!access) return fail("That person cannot access this board.", "validation");
  }
  await db.run(
    `INSERT INTO users (id, username, display_name, email, picture, created_at)
     VALUES (?, ?, ?, NULL, ?, ?)
     ON DUPLICATE KEY UPDATE
       username = VALUES(username),
       display_name = COALESCE(VALUES(display_name), display_name),
       picture = COALESCE(VALUES(picture), picture)`,
    [
      checked.username,
      checked.username,
      optionalText(assignee.displayName, LIMITS.title),
      assignee.picture ?? null,
      nowIso(),
    ],
  );
  return ok(checked.username);
}

async function resolveAssignee(
  db: Sql,
  projectId: string,
  assignee: TaskInput["assignee"],
  currentAssigneeId?: string | null,
): Promise<Result<string | null | undefined>> {
  if (assignee === undefined) return ok(undefined);
  if (assignee === null) return ok(null);
  return rememberAssignee(db, projectId, assignee, currentAssigneeId);
}

export async function resolveAssigneeById(
  db: Sql,
  projectId: string,
  assigneeId: string | null | undefined,
): Promise<Result<string | null | undefined>> {
  if (assigneeId === undefined) return ok(undefined);
  if (assigneeId === null) return ok(null);
  const trimmed = assigneeId.trim();
  if (!trimmed) return ok(null);
  if (isAgentId(trimmed)) {
    const member = await db.get<{ id: string }>(
      `SELECT a.id
       FROM memberships m
       JOIN agents a ON a.id = m.user_id
       WHERE m.project_id = ? AND a.id = ? AND a.revoked_at IS NULL`,
      [projectId, trimmed],
    );
    if (!member) return fail("That agent is not active on this project.", "validation");
    return ok(trimmed);
  }
  const checked = checkUsername(trimmed);
  if (!checked.ok) return fail(checked.error, "validation");
  const access = await loadAccess(db, projectId, checked.username);
  if (!access) return fail("That person cannot access this board.", "validation");
  const user = await ensureUser(db, checked.username);
  if (!user.ok) return user;
  return ok(user.value.id);
}

export async function getBoard(
  db: Sql,
  projectId: string,
  userId: string,
): Promise<{ project: ProjectView; role: Role; tasks: TaskView[]; categories: string[] } | null> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return null;
  const commentsByTask = new Map<string, CommentView[]>();
  for (const row of await loadCommentRows(db, projectId)) {
    const list = commentsByTask.get(row.task_id) ?? [];
    list.push(toComment(row));
    commentsByTask.set(row.task_id, list);
  }
  const tasks = (await loadTaskRows(db, projectId)).map((row) => toTask(row, commentsByTask.get(row.id) ?? []));
  return {
    project: toProject(access.project),
    role: access.role,
    tasks,
    categories: categorySuggestions(tasks.map((task) => task.category)),
  };
}

export async function listTasks(
  db: Sql,
  projectId: string,
  userId: string,
  filter?: {
    column?: string | null;
    assigneeId?: string | null;
    category?: string | null;
    platform?: string | null;
    claimed?: boolean | null;
    now?: string;
  },
): Promise<Result<TaskView[]>> {
  const board = await getBoard(db, projectId, userId);
  if (!board) return fail("Project not found.", "not_found");
  let tasks = board.tasks;
  if (filter?.column) {
    if (!isColumn(filter.column)) return fail("Invalid column.", "validation");
    tasks = tasks.filter((t) => t.column === filter.column);
  }
  if (filter?.assigneeId) {
    tasks = tasks.filter((t) => t.assigneeId === filter.assigneeId);
  }
  if (filter?.category) {
    tasks = tasks.filter((t) => t.category === filter.category);
  }
  if (filter?.platform) {
    if (!isPlatform(filter.platform)) return fail("Choose web or mobile.", "validation");
    tasks = tasks.filter((t) => t.platform === filter.platform);
  }
  if (filter?.claimed !== undefined && filter?.claimed !== null) {
    const nowMs = Date.parse(filter.now ?? nowIso());
    tasks = tasks.filter((t) => isClaimActive(t, nowMs) === filter.claimed);
  }
  return ok(tasks);
}

export async function getTask(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
): Promise<Result<TaskView>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  const task = await loadTaskView(db, projectId, taskId);
  if (!task) return fail("Task not found.", "not_found");
  return ok(task);
}

function parseEffort(value: string | null | undefined): Result<Effort | null> {
  const raw = (value ?? "").trim();
  if (!raw) return ok(null);
  if (!isEffort(raw)) return fail("Choose a t-shirt size.", "validation");
  return ok(raw);
}

function parsePlatform(value: string | null | undefined): Result<Platform | null> {
  const raw = (value ?? "").trim();
  if (!raw) return ok(null);
  if (!isPlatform(raw)) return fail("Choose web or mobile.", "validation");
  return ok(raw);
}

function parseDeadline(value: string | null | undefined): Result<string | null> {
  const raw = (value ?? "").trim();
  if (!raw) return ok(null);
  if (!isDeadline(raw)) return fail("Choose a deadline from the calendar.", "validation");
  return ok(raw);
}

function parseTaskInput(input: TaskInput): Result<{
  title: string;
  description: string | null;
  effort: Effort | null;
  platform: Platform | null;
  category: string | null;
  deadline: string | null;
}> {
  const title = cleanText(input.title, LIMITS.title);
  if (!title) return fail("Title is required.", "validation");
  const effort = parseEffort(input.effort);
  if (!effort.ok) return effort;
  const platform = parsePlatform(input.platform);
  if (!platform.ok) return platform;
  const deadline = parseDeadline(input.deadline);
  if (!deadline.ok) return deadline;
  return ok({
    title,
    description: optionalText(input.description, LIMITS.description),
    effort: effort.value,
    platform: platform.value,
    category: normalizeCategory(input.category),
    deadline: deadline.value,
  });
}

function isClaimedByOther(
  task: { claimed_by: string | null; claim_expires_at: string | null },
  actorId: string,
  nowMs: number,
): boolean {
  return (
    isClaimActive({ claimedBy: task.claimed_by, claimExpiresAt: task.claim_expires_at }, nowMs) &&
    task.claimed_by !== actorId
  );
}

export async function createTask(
  db: Sql,
  projectId: string,
  userId: string,
  input: TaskInput & { assigneeId?: string | null },
): Promise<Result<string>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not change tasks.", "forbidden");
  }
  const parsed = parseTaskInput(input);
  if (!parsed.ok) return parsed;
  const assignee =
    input.assignee !== undefined
      ? await resolveAssignee(db, projectId, input.assignee)
      : await resolveAssigneeById(db, projectId, input.assigneeId);
  if (!assignee.ok) return assignee;

  const id = randomUUID();
  const createdAt = nowIso();
  await db.transaction(async () => {
    const positionRow = await db.get<{ max_position: number }>(
      "SELECT COALESCE(MAX(position), -1) AS max_position FROM tasks WHERE project_id = ? AND column_name = 'backlog'",
      [projectId],
    );
    await db.run(
      `INSERT INTO tasks (
         id, project_id, creator_id, title, description, effort, platform, category, deadline,
         column_name, position, version, created_at, started_at, completed_at, assignee_id,
         claimed_by, claim_expires_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'backlog', ?, 1, ?, NULL, NULL, ?, NULL, NULL)`,
      [
        id,
        projectId,
        userId,
        parsed.value.title,
        parsed.value.description,
        parsed.value.effort,
        parsed.value.platform,
        parsed.value.category,
        parsed.value.deadline,
        Number(positionRow?.max_position ?? -1) + 1,
        createdAt,
        assignee.value ?? null,
      ],
    );
    await logActivity(db, {
      projectId,
      taskId: id,
      actorId: userId,
      action: "task.created",
      details: { title: parsed.value.title, column: "backlog" },
      createdAt,
    });
  });
  return ok(id);
}

export async function updateTask(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
  input: TaskInput,
  options?: { expectedVersion?: number; now?: string },
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not change tasks.", "forbidden");
  }
  const parsed = parseTaskInput(input);
  if (!parsed.ok) return parsed;

  const now = options?.now ?? nowIso();
  const nowMs = Date.parse(now);

  return db.transaction(async () => {
    const existing = await loadTaskRow(db, projectId, taskId);
    if (!existing) return fail("Task not found.", "not_found");

    if (isAgentId(userId) && isClaimedByOther(existing, userId, nowMs)) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task is currently claimed by another actor.", "conflict", current ?? undefined);
    }

    if (options?.expectedVersion !== undefined && Number(existing.version) !== options.expectedVersion) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task version conflict.", "conflict", current ?? undefined);
    }

    const assignee = await resolveAssignee(db, projectId, input.assignee, existing.assignee_id);
    if (!assignee.ok) return assignee;

    const fields = [
      "title = ?",
      "description = ?",
      "effort = ?",
      "platform = ?",
      "category = ?",
      "deadline = ?",
      "version = version + 1",
    ];
    const values: SqlValue[] = [
      parsed.value.title,
      parsed.value.description,
      parsed.value.effort,
      input.platform === undefined ? existing.platform : parsed.value.platform,
      parsed.value.category,
      parsed.value.deadline,
    ];
    if (assignee.value !== undefined) {
      fields.push("assignee_id = ?");
      values.push(assignee.value);
    }

    const where =
      options?.expectedVersion !== undefined
        ? "id = ? AND project_id = ? AND version = ?"
        : "id = ? AND project_id = ?";
    const whereParams: SqlValue[] =
      options?.expectedVersion !== undefined ? [taskId, projectId, options.expectedVersion] : [taskId, projectId];

    const result = await db.run(`UPDATE tasks SET ${fields.join(", ")} WHERE ${where}`, [
      ...values,
      ...whereParams,
    ]);
    if (result.changes === 0) {
      const current = await loadTaskView(db, projectId, taskId);
      if (!current) return fail("Task not found.", "not_found");
      return fail("Task version conflict.", "conflict", current);
    }

    await logActivity(db, {
      projectId,
      taskId,
      actorId: userId,
      action: "task.updated",
      details: { title: parsed.value.title },
      createdAt: now,
    });
    return ok(undefined);
  });
}

export async function patchTask(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
  patch: TaskPatchInput,
  options: { expectedVersion: number; now?: string },
): Promise<Result<TaskView>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not change tasks.", "forbidden");
  }
  if (!Number.isInteger(options.expectedVersion) || options.expectedVersion < 1) {
    return fail("A valid version number is required.", "validation");
  }

  const now = options.now ?? nowIso();
  const nowMs = Date.parse(now);

  return db.transaction(async () => {
    const existing = await loadTaskRow(db, projectId, taskId);
    if (!existing) return fail("Task not found.", "not_found");

    if (isAgentId(userId) && isClaimedByOther(existing, userId, nowMs)) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task is currently claimed by another actor.", "conflict", current ?? undefined);
    }

    if (Number(existing.version) !== options.expectedVersion) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task version conflict.", "conflict", current ?? undefined);
    }

    const nextTitle = patch.title !== undefined ? patch.title : existing.title;
    const nextDescription = patch.description !== undefined ? patch.description : existing.description;
    const nextEffort = patch.effort !== undefined ? patch.effort : existing.effort;
    const nextPlatform = patch.platform !== undefined ? patch.platform : existing.platform;
    const nextCategory = patch.category !== undefined ? patch.category : existing.category;
    const nextDeadline = patch.deadline !== undefined ? patch.deadline : existing.deadline;

    const parsed = parseTaskInput({
      title: nextTitle,
      description: nextDescription,
      effort: nextEffort,
      platform: nextPlatform,
      category: nextCategory,
      deadline: nextDeadline,
    });
    if (!parsed.ok) return parsed;

    const assignee =
      patch.assignee !== undefined
        ? await resolveAssignee(db, projectId, patch.assignee, existing.assignee_id)
        : patch.assigneeId !== undefined
          ? patch.assigneeId === existing.assignee_id
            ? ok(existing.assignee_id)
            : await resolveAssigneeById(db, projectId, patch.assigneeId)
          : ok(undefined);
    if (!assignee.ok) return assignee;

    const fields = [
      "title = ?",
      "description = ?",
      "effort = ?",
      "platform = ?",
      "category = ?",
      "deadline = ?",
      "version = version + 1",
    ];
    const values: SqlValue[] = [
      parsed.value.title,
      parsed.value.description,
      parsed.value.effort,
      parsed.value.platform,
      parsed.value.category,
      parsed.value.deadline,
    ];
    if (assignee.value !== undefined) {
      fields.push("assignee_id = ?");
      values.push(assignee.value);
    }

    const result = await db.run(
      `UPDATE tasks SET ${fields.join(", ")} WHERE id = ? AND project_id = ? AND version = ?`,
      [...values, taskId, projectId, options.expectedVersion],
    );
    if (result.changes === 0) {
      const current = await loadTaskView(db, projectId, taskId);
      if (!current) return fail("Task not found.", "not_found");
      return fail("Task version conflict.", "conflict", current);
    }

    const changedFields = Object.keys(patch).filter((k) => patch[k as keyof TaskPatchInput] !== undefined);
    await logActivity(db, {
      projectId,
      taskId,
      actorId: userId,
      action: "task.updated",
      details: { title: parsed.value.title, fields: changedFields },
      createdAt: now,
    });

    const updated = await loadTaskView(db, projectId, taskId);
    if (!updated) return fail("Task not found.", "not_found");
    return ok(updated);
  });
}

export async function deleteTask(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canDeleteTask(access.role, userId)) {
    return fail(
      isAgentId(userId) ? "Agents cannot delete tasks." : "You can view this board, but not change tasks.",
      "forbidden",
    );
  }
  return db.transaction(async () => {
    const existing = await db.get<{ id: string; title: string }>(
      "SELECT id, title FROM tasks WHERE id = ? AND project_id = ?",
      [taskId, projectId],
    );
    if (!existing) return fail("Task not found.", "not_found");
    await db.run("DELETE FROM tasks WHERE id = ? AND project_id = ?", [taskId, projectId]);
    await logActivity(db, {
      projectId,
      taskId: null,
      actorId: userId,
      action: "task.deleted",
      details: { taskId, title: existing.title },
    });
    return ok(undefined);
  });
}

export async function moveTask(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
  input: { column: string; position?: number; expectedVersion?: number; now?: string },
): Promise<Result<TaskView>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not move tasks.", "forbidden");
  }
  if (!isColumn(input.column)) return fail("Invalid column.", "validation");
  if (input.position !== undefined && (!Number.isInteger(input.position) || input.position < 0)) {
    return fail("Position must be a non-negative integer.", "validation");
  }
  if (
    input.expectedVersion !== undefined &&
    (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1)
  ) {
    return fail("A valid version number is required.", "validation");
  }

  const targetColumn = input.column;
  const now = input.now ?? nowIso();
  const nowMs = Date.parse(now);

  return db.transaction(async () => {
    const rows = await loadTaskRows(db, projectId);
    const target = rows.find((r) => r.id === taskId);
    if (!target) return fail("Task not found.", "not_found");

    if (isAgentId(userId) && isClaimedByOther(target, userId, nowMs)) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task is currently claimed by another actor.", "conflict", current ?? undefined);
    }

    if (input.expectedVersion !== undefined && Number(target.version) !== input.expectedVersion) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task version conflict.", "conflict", current ?? undefined);
    }

    const order: Record<ColumnId, string[]> = {
      backlog: [],
      in_progress: [],
      done: [],
    };
    for (const col of COLUMNS) {
      order[col] = rows
        .filter((r) => r.column_name === col && r.id !== taskId)
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map((r) => r.id);
    }
    const list = order[targetColumn];
    const insertAt =
      input.position === undefined ? list.length : Math.max(0, Math.min(input.position, list.length));
    list.splice(insertAt, 0, taskId);

    const boardRows = rows.map((row) => ({
      ...row,
      column: row.column_name,
      position: Number(row.position),
      startedAt: row.started_at,
      completedAt: row.completed_at,
    }));
    const next = applyColumnOrder(boardRows, order, now);

    const prevById = new Map(rows.map((r) => [r.id, r]));
    for (const task of next) {
      const prev = prevById.get(task.id)!;
      const isMoved = task.id === taskId;
      const changed =
        prev.column_name !== task.column ||
        Number(prev.position) !== task.position ||
        prev.started_at !== task.startedAt ||
        prev.completed_at !== task.completedAt;
      if (!changed && !isMoved) continue;

      if (isMoved && input.expectedVersion !== undefined) {
        const res = await db.run(
          `UPDATE tasks
           SET column_name = ?, position = ?, started_at = ?, completed_at = ?, version = version + 1
           WHERE id = ? AND project_id = ? AND version = ?`,
          [task.column, task.position, task.startedAt, task.completedAt, task.id, projectId, input.expectedVersion],
        );
        if (res.changes === 0) {
          const current = await loadTaskView(db, projectId, taskId);
          if (!current) return fail("Task not found.", "not_found");
          return fail("Task version conflict.", "conflict", current);
        }
      } else {
        await db.run(
          `UPDATE tasks
           SET column_name = ?, position = ?, started_at = ?, completed_at = ?, version = version + 1
           WHERE id = ? AND project_id = ?`,
          [task.column, task.position, task.startedAt, task.completedAt, task.id, projectId],
        );
      }
    }

    await logActivity(db, {
      projectId,
      taskId,
      actorId: userId,
      action: "task.moved",
      details: {
        fromColumn: target.column_name,
        toColumn: targetColumn,
        position: insertAt,
      },
      createdAt: now,
    });

    const updated = await loadTaskView(db, projectId, taskId);
    if (!updated) return fail("Task not found.", "not_found");
    return ok(updated);
  });
}

export async function saveTaskOrder(
  db: Sql,
  projectId: string,
  userId: string,
  order: Record<ColumnId, string[]>,
  now = nowIso(),
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not move tasks.", "forbidden");
  }
  const nowMs = Date.parse(now);
  try {
    return await db.transaction(async () => {
      const rows = await loadTaskRows(db, projectId);
      const boardRows = rows.map((row) => ({
        ...row,
        column: row.column_name,
        position: Number(row.position),
        startedAt: row.started_at,
        completedAt: row.completed_at,
      }));
      const next = applyColumnOrder(boardRows, order, now);
      const prevById = new Map(rows.map((r) => [r.id, r]));

      for (const task of next) {
        const prev = prevById.get(task.id)!;
        const changed =
          prev.column_name !== task.column ||
          Number(prev.position) !== task.position ||
          prev.started_at !== task.startedAt ||
          prev.completed_at !== task.completedAt;
        if (!changed) continue;
        if (isAgentId(userId) && isClaimedByOther(prev, userId, nowMs)) {
          const current = await loadTaskView(db, projectId, task.id);
          return fail("Task is currently claimed by another actor.", "conflict", current ?? undefined);
        }
        await db.run(
          `UPDATE tasks
           SET column_name = ?, position = ?, started_at = ?, completed_at = ?, version = version + 1
           WHERE id = ? AND project_id = ?`,
          [task.column, task.position, task.startedAt, task.completedAt, task.id, projectId],
        );
        if (prev.column_name !== task.column) {
          await logActivity(db, {
            projectId,
            taskId: task.id,
            actorId: userId,
            action: "task.moved",
            details: {
              fromColumn: prev.column_name,
              toColumn: task.column,
              position: task.position,
            },
            createdAt: now,
          });
        }
      }
      return ok(undefined);
    });
  } catch {
    return fail("Could not save the new order.", "validation");
  }
}

export async function claimTask(
  db: Sql,
  projectId: string,
  actorId: string,
  taskId: string,
  options?: { leaseMinutes?: number; now?: string },
): Promise<Result<TaskView>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not claim tasks.", "forbidden");
  }
  const leaseMinutes = options?.leaseMinutes ?? DEFAULT_CLAIM_LEASE_MINUTES;
  if (
    !Number.isInteger(leaseMinutes) ||
    leaseMinutes < MIN_CLAIM_LEASE_MINUTES ||
    leaseMinutes > MAX_CLAIM_LEASE_MINUTES
  ) {
    return fail(
      `Lease must be an integer between ${MIN_CLAIM_LEASE_MINUTES} and ${MAX_CLAIM_LEASE_MINUTES} minutes.`,
      "validation",
    );
  }

  const now = options?.now ?? nowIso();
  const nowMs = Date.parse(now);
  const expiresAt = new Date(nowMs + leaseMinutes * 60_000).toISOString();

  return db.transaction(async () => {
    const existing = await loadTaskRow(db, projectId, taskId);
    if (!existing) return fail("Task not found.", "not_found");
    if (isClaimedByOther(existing, actorId, nowMs)) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Task is currently claimed by another actor.", "conflict", current ?? undefined);
    }
    const renewed =
      isClaimActive({ claimedBy: existing.claimed_by, claimExpiresAt: existing.claim_expires_at }, nowMs) &&
      existing.claimed_by === actorId;

    await db.run(
      `UPDATE tasks
       SET claimed_by = ?, claim_expires_at = ?, version = version + 1
       WHERE id = ? AND project_id = ?`,
      [actorId, expiresAt, taskId, projectId],
    );

    await logActivity(db, {
      projectId,
      taskId,
      actorId,
      action: "task.claimed",
      details: { leaseMinutes, expiresAt, renewed },
      createdAt: now,
    });

    const updated = await loadTaskView(db, projectId, taskId);
    if (!updated) return fail("Task not found.", "not_found");
    return ok(updated);
  });
}

export async function releaseTask(
  db: Sql,
  projectId: string,
  actorId: string,
  taskId: string,
  options?: { now?: string },
): Promise<Result<TaskView>> {
  const access = await loadAccess(db, projectId, actorId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canEditTasks(access.role)) {
    return fail("You can view this board, but not release tasks.", "forbidden");
  }

  const now = options?.now ?? nowIso();
  const nowMs = Date.parse(now);

  return db.transaction(async () => {
    const existing = await loadTaskRow(db, projectId, taskId);
    if (!existing) return fail("Task not found.", "not_found");

    if (isAgentId(actorId) && isClaimedByOther(existing, actorId, nowMs)) {
      const current = await loadTaskView(db, projectId, taskId);
      return fail("Cannot release a task claimed by another actor.", "conflict", current ?? undefined);
    }

    if (existing.claimed_by !== null || existing.claim_expires_at !== null) {
      await db.run(
        `UPDATE tasks
         SET claimed_by = NULL, claim_expires_at = NULL, version = version + 1
         WHERE id = ? AND project_id = ?`,
        [taskId, projectId],
      );
      await logActivity(db, {
        projectId,
        taskId,
        actorId,
        action: "task.released",
        details: {
          previousClaimedBy: existing.claimed_by,
          forced: Boolean(existing.claimed_by && existing.claimed_by !== actorId),
        },
        createdAt: now,
      });
    }

    const updated = await loadTaskView(db, projectId, taskId);
    if (!updated) return fail("Task not found.", "not_found");
    return ok(updated);
  });
}

export async function listComments(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
): Promise<Result<CommentView[]>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  const task = await db.get("SELECT id FROM tasks WHERE id = ? AND project_id = ?", [taskId, projectId]);
  if (!task) return fail("Task not found.", "not_found");
  const rows = await loadTaskCommentRows(db, taskId);
  return ok(rows.map(toComment));
}

export async function addComment(
  db: Sql,
  projectId: string,
  userId: string,
  taskId: string,
  body: string,
): Promise<Result<string>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  if (!canComment(access.role)) return fail("You cannot comment on this task.", "forbidden");
  const text = cleanText(body, LIMITS.comment);
  if (!text) return fail("Write a comment first.", "validation");
  const task = await db.get("SELECT id FROM tasks WHERE id = ? AND project_id = ?", [taskId, projectId]);
  if (!task) return fail("Task not found.", "not_found");
  const id = randomUUID();
  const createdAt = nowIso();
  await db.transaction(async () => {
    await db.run(
      "INSERT INTO comments (id, task_id, author_id, body, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL)",
      [id, taskId, userId, text, createdAt],
    );
    await logActivity(db, {
      projectId,
      taskId,
      actorId: userId,
      action: "comment.created",
      details: { commentId: id },
      createdAt,
    });
  });
  return ok(id);
}

export async function updateComment(
  db: Sql,
  projectId: string,
  userId: string,
  commentId: string,
  body: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  const text = cleanText(body, LIMITS.comment);
  if (!text) return fail("Write a comment first.", "validation");
  const comment = await db.get<{ author_id: string; task_id: string }>(
    `SELECT c.author_id, c.task_id
     FROM comments c
     JOIN tasks t ON t.id = c.task_id
     WHERE c.id = ? AND t.project_id = ?`,
    [commentId, projectId],
  );
  if (!comment) return fail("Comment not found.", "not_found");
  if (comment.author_id !== userId) return fail("You can only edit your own comments.", "forbidden");
  const updatedAt = nowIso();
  await db.transaction(async () => {
    await db.run("UPDATE comments SET body = ?, updated_at = ? WHERE id = ?", [text, updatedAt, commentId]);
    await logActivity(db, {
      projectId,
      taskId: comment.task_id,
      actorId: userId,
      action: "comment.updated",
      details: { commentId },
      createdAt: updatedAt,
    });
  });
  return ok(undefined);
}

export async function deleteComment(
  db: Sql,
  projectId: string,
  userId: string,
  commentId: string,
): Promise<Result<void>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  const comment = await db.get<{ author_id: string; task_id: string }>(
    `SELECT c.author_id, c.task_id
     FROM comments c
     JOIN tasks t ON t.id = c.task_id
     WHERE c.id = ? AND t.project_id = ?`,
    [commentId, projectId],
  );
  if (!comment) return fail("Comment not found.", "not_found");
  if (comment.author_id !== userId) return fail("You can only delete your own comments.", "forbidden");
  await db.transaction(async () => {
    await db.run("DELETE FROM comments WHERE id = ?", [commentId]);
    await logActivity(db, {
      projectId,
      taskId: comment.task_id,
      actorId: userId,
      action: "comment.deleted",
      details: { commentId },
    });
  });
  return ok(undefined);
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

function parseActivityDetails(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export async function listProjectActivity(
  db: Sql,
  projectId: string,
  userId: string,
  options?: { taskId?: string | null; limit?: number },
): Promise<Result<ActivityView[]>> {
  const access = await loadAccess(db, projectId, userId);
  if (!access) return fail("Project not found.", "not_found");
  const limit = Math.max(1, Math.min(200, Math.floor(options?.limit ?? 50)));
  const params: SqlValue[] = [projectId];
  let where = "a.project_id = ?";
  if (options?.taskId) {
    where += " AND a.task_id = ?";
    params.push(options.taskId);
  }
  params.push(limit);

  const rows = await db.all<ActivityRow>(
    `SELECT a.*, COALESCE(NULLIF(u.display_name, ''), u.username) AS actor_name
     FROM task_activity a
     JOIN users u ON u.id = a.actor_id
     WHERE ${where}
     ORDER BY a.created_at DESC
     LIMIT ?`,
    params,
  );
  return ok(
    rows.map((row) => ({
      id: row.id,
      projectId: row.project_id,
      taskId: row.task_id,
      actorId: row.actor_id,
      actorName: row.actor_name,
      actorIsAgent: isAgentId(row.actor_id),
      action: row.action,
      details: parseActivityDetails(row.details),
      createdAt: row.created_at,
    })),
  );
}
