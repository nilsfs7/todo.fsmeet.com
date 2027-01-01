import type { ColumnId, Effort, Platform, Role } from "./domain";

export type CommentView = {
  id: string;
  body: string;
  createdAt: string;
  updatedAt: string | null;
  authorId: string;
  authorName: string;
};

export type TaskView = {
  id: string;
  title: string;
  description: string | null;
  effort: Effort | null;
  platform: Platform | null;
  category: string | null;
  deadline: string | null;
  column: ColumnId;
  position: number;
  version: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  creatorId: string;
  creatorName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  claimedBy: string | null;
  claimedByName: string | null;
  claimExpiresAt: string | null;
  comments: CommentView[];
};

export type AssigneeInput = {
  id: string;
  username: string;
  displayName: string | null;
  picture: string | null;
};

export type ProjectView = {
  id: string;
  title: string;
  description: string | null;
  createdAt: string;
  publicRead: boolean;
  platformEnabled: boolean;
  ownerId: string;
  ownerName: string;
};

export type ProjectListItem = ProjectView & {
  role: Role;
};

export type MemberView = {
  userId: string;
  username: string;
  displayName: string;
  role: "read" | "edit";
};

export type AgentView = {
  id: string;
  name: string;
  ownerId: string;
  role: "read" | "edit";
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export type OwnedAgentSummary = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type AuthenticatedAgent = {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export type ActivityAction =
  | "task.created"
  | "task.updated"
  | "task.moved"
  | "task.deleted"
  | "task.claimed"
  | "task.released"
  | "comment.created"
  | "comment.updated"
  | "comment.deleted";

export type ActivityView = {
  id: string;
  projectId: string;
  taskId: string | null;
  actorId: string;
  actorName: string;
  actorIsAgent: boolean;
  action: ActivityAction;
  details: Record<string, unknown> | null;
  createdAt: string;
};

export type TaskInput = {
  title: string;
  description?: string | null;
  effort?: string | null;
  platform?: string | null;
  category?: string | null;
  deadline?: string | null;
  assignee?: AssigneeInput | null;
};

export type TaskPatchInput = {
  title?: string;
  description?: string | null;
  effort?: string | null;
  platform?: string | null;
  category?: string | null;
  deadline?: string | null;
  assignee?: AssigneeInput | null;
  assigneeId?: string | null;
};

export type CommentInput = {
  body: string;
};
