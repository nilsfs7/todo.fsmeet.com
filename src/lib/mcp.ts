import {
  addComment,
  claimTask,
  createTask,
  getTask,
  listComments,
  listProjectActivity,
  listTasks,
  listVisibleProjects,
  moveTask,
  patchTask,
  releaseTask,
  type Result,
} from "./data";
import type { Sql } from "./db";
import type { AuthenticatedAgent } from "./types";

export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_INFO = {
  name: "todo-fsmeet",
  version: "0.3.0",
};

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "get_me",
    description: "Return metadata about the authenticated agent.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_projects",
    description: "List all projects this agent has access to, along with its role (read or edit) and whether Platform is enabled (platformEnabled).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_tasks",
    description: "List tasks in a project, with optional filters by column, assignee, category, platform, or claim state.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "Project UUID" },
        column: { type: "string", enum: ["backlog", "in_progress", "done"] },
        assigneeId: { type: "string", description: "Filter by assignee user or agent ID" },
        category: { type: "string" },
        platform: { type: "string", enum: ["web", "mobile"] },
        claimed: { type: "boolean", description: "Filter by whether the task has an active claim" },
      },
      required: ["projectId"],
      additionalProperties: false,
    },
  },
  {
    name: "get_task",
    description: "Get a single task including its comments, version, and claim state.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
      },
      required: ["projectId", "taskId"],
      additionalProperties: false,
    },
  },
  {
    name: "create_task",
    description: "Create a new task in Backlog. Requires edit role.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        title: { type: "string" },
        description: { type: ["string", "null"] },
        effort: { type: ["string", "null"], enum: ["xs", "s", "m", "l", "xl", null] },
        platform: { type: ["string", "null"], enum: ["web", "mobile", null], description: "Optional platform: web or mobile. Null or omitted means no platform on creation; omitting it on update keeps the stored value. Stored as given even when Platform is disabled for the board." },
        category: { type: ["string", "null"] },
        deadline: { type: ["string", "null"], description: "Calendar day as YYYY-MM-DD" },
        assigneeId: { type: ["string", "null"], description: "User or agent ID with access to this board" },
      },
      required: ["projectId", "title"],
      additionalProperties: false,
    },
  },
  {
    name: "update_task",
    description: "Partially update a task. Requires edit role and the current version for optimistic locking.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        version: { type: "integer", minimum: 1, description: "Current task version" },
        title: { type: "string" },
        description: { type: ["string", "null"] },
        effort: { type: ["string", "null"], enum: ["xs", "s", "m", "l", "xl", null] },
        platform: { type: ["string", "null"], enum: ["web", "mobile", null], description: "Optional platform: web or mobile. Null or omitted means no platform on creation; omitting it on update keeps the stored value. Stored as given even when Platform is disabled for the board." },
        category: { type: ["string", "null"] },
        deadline: { type: ["string", "null"], description: "Calendar day as YYYY-MM-DD; null to clear" },
        assigneeId: { type: ["string", "null"], description: "User or agent ID with access to this board; null to unassign" },
      },
      required: ["projectId", "taskId", "version"],
      additionalProperties: false,
    },
  },
  {
    name: "move_task",
    description: "Move a task to another column or position. Requires edit role and current version.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        column: { type: "string", enum: ["backlog", "in_progress", "done"] },
        position: { type: "integer", minimum: 0, description: "0-based target index in column (defaults to end)" },
        version: { type: "integer", minimum: 1, description: "Current task version" },
      },
      required: ["projectId", "taskId", "column", "version"],
      additionalProperties: false,
    },
  },
  {
    name: "claim_task",
    description: "Claim a task with a renewable lease (default 30 min) so other agents do not edit it concurrently.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        leaseMinutes: { type: "integer", minimum: 1, maximum: 480 },
      },
      required: ["projectId", "taskId"],
      additionalProperties: false,
    },
  },
  {
    name: "release_task",
    description: "Release this agent's claim on a task.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
      },
      required: ["projectId", "taskId"],
      additionalProperties: false,
    },
  },
  {
    name: "list_comments",
    description: "List comments on a task.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
      },
      required: ["projectId", "taskId"],
      additionalProperties: false,
    },
  },
  {
    name: "add_comment",
    description: "Add a comment to a task.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        body: { type: "string" },
      },
      required: ["projectId", "taskId", "body"],
      additionalProperties: false,
    },
  },
  {
    name: "list_activity",
    description: "List recent activity log entries for a project, optionally filtered by taskId.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string" },
        taskId: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["projectId"],
      additionalProperties: false,
    },
  },
];

type JsonRpcId = string | number | null;

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
};

export type McpHttpResult =
  | { status: 202 }
  | { status: 200; body: Record<string, unknown> };

function rpcOk(id: JsonRpcId, result: unknown): McpHttpResult {
  return { status: 200, body: { jsonrpc: "2.0", id, result } };
}

function rpcErr(id: JsonRpcId, code: number, message: string): McpHttpResult {
  return { status: 200, body: { jsonrpc: "2.0", id, error: { code, message } } };
}

function toolOk(data: unknown) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

function toolError(result: Extract<Result<unknown>, { ok: false }>) {
  const payload: Record<string, unknown> = {
    error: result.error,
    code: result.code ?? "validation",
  };
  if (result.current) payload.task = result.current;
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

function optStr(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  return typeof v === "string" ? v : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" ? v : undefined;
}

async function callTool(
  db: Sql,
  agent: AuthenticatedAgent,
  name: string,
  args: Record<string, unknown>,
): Promise<ReturnType<typeof toolOk> | ReturnType<typeof toolError> | null> {
  switch (name) {
    case "get_me":
      return toolOk({ agent });

    case "list_projects": {
      const visible = await listVisibleProjects(db, agent.id);
      return toolOk({ projects: [...visible.owned, ...visible.shared, ...visible.publicBoards] });
    }

    case "list_tasks": {
      const projectId = str(args.projectId);
      if (!projectId) return toolError({ ok: false, error: "projectId is required.", code: "validation" });
      const res = await listTasks(db, projectId, agent.id, {
        column: optStr(args.column),
        assigneeId: optStr(args.assigneeId),
        category: optStr(args.category),
        platform: optStr(args.platform),
        claimed: typeof args.claimed === "boolean" ? args.claimed : null,
      });
      return res.ok ? toolOk({ tasks: res.value }) : toolError(res);
    }

    case "get_task": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      if (!projectId || !taskId) {
        return toolError({ ok: false, error: "projectId and taskId are required.", code: "validation" });
      }
      const res = await getTask(db, projectId, agent.id, taskId);
      return res.ok ? toolOk({ task: res.value }) : toolError(res);
    }

    case "create_task": {
      const projectId = str(args.projectId);
      const title = str(args.title);
      if (!projectId || !title) {
        return toolError({ ok: false, error: "projectId and title are required.", code: "validation" });
      }
      const created = await createTask(db, projectId, agent.id, {
        title,
        description: optStr(args.description),
        effort: optStr(args.effort),
        platform: optStr(args.platform),
        category: optStr(args.category),
        deadline: optStr(args.deadline),
        assigneeId: optStr(args.assigneeId),
      });
      if (!created.ok) return toolError(created);
      const task = await getTask(db, projectId, agent.id, created.value);
      return task.ok ? toolOk({ task: task.value }) : toolError(task);
    }

    case "update_task": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      const version = num(args.version);
      if (!projectId || !taskId || version === undefined) {
        return toolError({
          ok: false,
          error: "projectId, taskId, and version are required.",
          code: "validation",
        });
      }
      const res = await patchTask(
        db,
        projectId,
        agent.id,
        taskId,
        {
          title: str(args.title),
          description: optStr(args.description),
          effort: optStr(args.effort),
          platform: optStr(args.platform),
          category: optStr(args.category),
          deadline: optStr(args.deadline),
          assigneeId: optStr(args.assigneeId),
        },
        { expectedVersion: version },
      );
      return res.ok ? toolOk({ task: res.value }) : toolError(res);
    }

    case "move_task": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      const column = str(args.column);
      const version = num(args.version);
      if (!projectId || !taskId || !column || version === undefined) {
        return toolError({
          ok: false,
          error: "projectId, taskId, column, and version are required.",
          code: "validation",
        });
      }
      const res = await moveTask(db, projectId, agent.id, taskId, {
        column,
        position: num(args.position),
        expectedVersion: version,
      });
      return res.ok ? toolOk({ task: res.value }) : toolError(res);
    }

    case "claim_task": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      if (!projectId || !taskId) {
        return toolError({ ok: false, error: "projectId and taskId are required.", code: "validation" });
      }
      const res = await claimTask(db, projectId, agent.id, taskId, {
        leaseMinutes: num(args.leaseMinutes),
      });
      return res.ok ? toolOk({ task: res.value }) : toolError(res);
    }

    case "release_task": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      if (!projectId || !taskId) {
        return toolError({ ok: false, error: "projectId and taskId are required.", code: "validation" });
      }
      const res = await releaseTask(db, projectId, agent.id, taskId);
      return res.ok ? toolOk({ task: res.value }) : toolError(res);
    }

    case "list_comments": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      if (!projectId || !taskId) {
        return toolError({ ok: false, error: "projectId and taskId are required.", code: "validation" });
      }
      const res = await listComments(db, projectId, agent.id, taskId);
      return res.ok ? toolOk({ comments: res.value }) : toolError(res);
    }

    case "add_comment": {
      const projectId = str(args.projectId);
      const taskId = str(args.taskId);
      const body = str(args.body);
      if (!projectId || !taskId || body === undefined) {
        return toolError({ ok: false, error: "projectId, taskId, and body are required.", code: "validation" });
      }
      const created = await addComment(db, projectId, agent.id, taskId, body);
      if (!created.ok) return toolError(created);
      const comments = await listComments(db, projectId, agent.id, taskId);
      if (!comments.ok) return toolError(comments);
      const comment = comments.value.find((c) => c.id === created.value) ?? null;
      return toolOk({ comment });
    }

    case "list_activity": {
      const projectId = str(args.projectId);
      if (!projectId) return toolError({ ok: false, error: "projectId is required.", code: "validation" });
      const res = await listProjectActivity(db, projectId, agent.id, {
        taskId: str(args.taskId),
        limit: num(args.limit),
      });
      return res.ok ? toolOk({ activity: res.value }) : toolError(res);
    }

    default:
      return null;
  }
}

export async function handleMcpRequest(
  db: Sql,
  agent: AuthenticatedAgent,
  raw: unknown,
): Promise<McpHttpResult> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return rpcErr(null, -32600, "Invalid Request");
  }
  const req = raw as Partial<JsonRpcRequest>;
  const hasId = Object.prototype.hasOwnProperty.call(req, "id");
  const id: JsonRpcId = hasId ? (req.id ?? null) : null;

  if (req.jsonrpc !== "2.0" || typeof req.method !== "string") {
    return rpcErr(id, -32600, "Invalid Request");
  }

  // Notifications have no id and require 202 Accepted with no body
  if (!hasId) {
    return { status: 202 };
  }

  switch (req.method) {
    case "initialize": {
      const requestedVersion =
        req.params && typeof req.params.protocolVersion === "string"
          ? req.params.protocolVersion
          : MCP_PROTOCOL_VERSION;
      return rpcOk(id, {
        protocolVersion: requestedVersion,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
      });
    }

    case "ping":
      return rpcOk(id, {});

    case "tools/list":
      return rpcOk(id, { tools: MCP_TOOLS });

    case "tools/call": {
      const params = req.params;
      if (!params || typeof params.name !== "string") {
        return rpcErr(id, -32602, "Invalid params: tool name is required");
      }
      const args =
        params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      const toolResult = await callTool(db, agent, params.name, args);
      if (!toolResult) {
        return rpcErr(id, -32601, `Unknown tool: ${params.name}`);
      }
      return rpcOk(id, toolResult);
    }

    default:
      return rpcErr(id, -32601, `Method not found: ${req.method}`);
  }
}
