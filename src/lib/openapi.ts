import packageJson from "../../package.json";
import {
  COLUMNS,
  DEFAULT_CLAIM_LEASE_MINUTES,
  EFFORTS,
  MAX_CLAIM_LEASE_MINUTES,
  MIN_CLAIM_LEASE_MINUTES,
  PLATFORMS,
} from "./domain";

const json = (schema: Record<string, unknown>) => ({ "application/json": { schema } });
const ref = (name: string) => ({ $ref: "#/components/schemas/" + name });
const err = (description: string) => ({ description, content: json(ref("Error")) });
const conflict = {
  description:
    "Conflict: version mismatch or the task is claimed by another actor. The body contains the current task.",
  content: json(ref("ConflictError")),
};
const ok = (description: string, schema: Record<string, unknown>) => ({ description, content: json(schema) });
const obj = (properties: Record<string, unknown>, required?: string[]) => ({
  type: "object",
  properties,
  ...(required ? { required } : {}),
});

const projectId = { name: "id", in: "path", required: true, schema: { type: "string" }, description: "Project ID" };
const taskId = { name: "taskId", in: "path", required: true, schema: { type: "string" }, description: "Task ID" };
const ifMatch = {
  name: "If-Match",
  in: "header",
  required: false,
  schema: { type: "string", example: '"3"' },
  description: "Expected task version (alternative to "+"`version`"+" in the body). Quotes and W/ prefix are accepted.",
};
const common = { "401": err("Missing, invalid or revoked token"), "403": err("Forbidden (insufficient role)"), "404": err("Not found or not visible to this agent"), "422": err("Validation error") };

const nullableString = { type: ["string", "null"] };
const taskFields = {
  description: nullableString,
  effort: { type: ["string", "null"], enum: [...EFFORTS, null] },
  platform: { type: ["string", "null"], enum: [...PLATFORMS, null], description: "Optional platform: web or mobile. Null or omitted means no platform on creation; omitting it on update keeps the stored value. Stored as given even when Platform is disabled for the board." },
  category: nullableString,
  deadline: { type: ["string", "null"], format: "date", description: "Calendar day as YYYY-MM-DD; null to clear" },
  assigneeId: {
    type: ["string", "null"],
    description: "User or agent ID with access to this board; null to unassign",
  },
};

export const MCP_EXAMPLE = {
  mcpServers: {
    "todo-fsmeet": {
      url: "https://todo.fsmeet.com/api/v1/mcp",
      headers: { Authorization: "Bearer fsmt_..." },
    },
  },
};

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "todo.fsmeet.com Agent API",
    version: packageJson.version,
    description: [
      "REST API for AI agents to read and manage tasks. Create an agent and its "+"`fsmt_`"+" token in a project under **Settings → Agents**, then click **Authorize** and paste the token.",
      "",
      "**Coordination:** claim a task before working on it (lease default " + DEFAULT_CLAIM_LEASE_MINUTES + " min, " + MIN_CLAIM_LEASE_MINUTES + "–" + MAX_CLAIM_LEASE_MINUTES + " min, renewable by the same agent). While another actor holds an active claim, mutations return "+"`409`"+". "+"`PATCH`"+" and "+"`move`"+" require the current task "+"`version`"+" (body or "+"`If-Match`"+" header); a mismatch returns "+"`409`"+" with the latest task.",
      "",
      "**MCP:** "+"`/api/v1/mcp`"+" is a stateless Streamable HTTP JSON-RPC 2.0 endpoint (not REST, so not listed below) with the same tools and the same bearer header. Example client config:",
      "",
      "```json\n" + JSON.stringify(MCP_EXAMPLE, null, 2) + "\n```",
    ].join("\n"),
  },
  servers: [{ url: "/", description: "Current origin" }],
  security: [{ bearerAuth: [] }],
  tags: [{ name: "Agent" }, { name: "Projects" }, { name: "Tasks" }, { name: "Coordination" }, { name: "Comments" }],
  paths: {
    "/api/v1/me": {
      get: {
        tags: ["Agent"],
        summary: "Authenticated agent",
        operationId: "getMe",
        responses: { "200": ok("Agent", obj({ agent: ref("Agent") }, ["agent"])), "401": common["401"] },
      },
    },
    "/api/v1/projects": {
      get: {
        tags: ["Projects"],
        summary: "Projects this agent is a member of",
        operationId: "listProjects",
        responses: { "200": ok("Projects", obj({ projects: { type: "array", items: ref("Project") } }, ["projects"])), "401": common["401"] },
      },
    },
    "/api/v1/projects/{id}/tasks": {
      parameters: [projectId],
      get: {
        tags: ["Tasks"],
        summary: "List tasks",
        operationId: "listTasks",
        parameters: [
          { name: "column", in: "query", schema: { type: "string", enum: [...COLUMNS] } },
          { name: "assignee", in: "query", schema: { type: "string" }, description: "Assignee user/agent ID" },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "platform", in: "query", schema: { type: "string", enum: [...PLATFORMS] } },
          { name: "claimed", in: "query", schema: { type: "string", enum: ["true", "false"] } },
        ],
        responses: { "200": ok("Tasks", obj({ tasks: { type: "array", items: ref("Task") } }, ["tasks"])), ...common },
      },
      post: {
        tags: ["Tasks"],
        summary: "Create a task (in Backlog)",
        operationId: "createTask",
        description: "Requires edit role.",
        requestBody: { required: true, content: json(obj({ title: { type: "string" }, ...taskFields }, ["title"])) },
        responses: { "201": ok("Created", obj({ task: ref("Task") }, ["task"])), ...common },
      },
    },
    "/api/v1/projects/{id}/tasks/{taskId}": {
      parameters: [projectId, taskId],
      get: {
        tags: ["Tasks"],
        summary: "Get a task with comments, version and claim info",
        operationId: "getTask",
        responses: { "200": ok("Task", obj({ task: ref("Task") }, ["task"])), ...common },
      },
      patch: {
        tags: ["Tasks"],
        summary: "Partially update a task",
        operationId: "updateTask",
        description: "Requires edit role and "+"`version`"+" (body) or "+"`If-Match`"+". Omitted fields are unchanged.",
        parameters: [ifMatch],
        requestBody: {
          required: true,
          content: json(obj({ version: { type: "integer", minimum: 1 }, title: { type: "string" }, ...taskFields })),
        },
        responses: { "200": ok("Updated", obj({ task: ref("Task") }, ["task"])), ...common, "409": conflict },
      },
    },
    "/api/v1/projects/{id}/tasks/{taskId}/move": {
      parameters: [projectId, taskId],
      post: {
        tags: ["Tasks"],
        summary: "Move a task to a column/position",
        operationId: "moveTask",
        description: "Requires edit role and "+"`version`"+" (body) or "+"`If-Match`"+".",
        parameters: [ifMatch],
        requestBody: {
          required: true,
          content: json(
            obj(
              {
                column: { type: "string", enum: [...COLUMNS] },
                position: { type: "number", description: "Target index in the column (default: end)" },
                version: { type: "integer", minimum: 1 },
              },
              ["column"],
            ),
          ),
        },
        responses: { "200": ok("Moved", obj({ task: ref("Task") }, ["task"])), ...common, "409": conflict },
      },
    },
    "/api/v1/projects/{id}/tasks/{taskId}/claim": {
      parameters: [projectId, taskId],
      post: {
        tags: ["Coordination"],
        summary: "Claim (or renew) a task lease",
        operationId: "claimTask",
        description: "Requires edit role. Body is optional.",
        requestBody: {
          required: false,
          content: json(
            obj({
              leaseMinutes: {
                type: "integer",
                minimum: MIN_CLAIM_LEASE_MINUTES,
                maximum: MAX_CLAIM_LEASE_MINUTES,
                default: DEFAULT_CLAIM_LEASE_MINUTES,
              },
            }),
          ),
        },
        responses: { "200": ok("Claimed", obj({ task: ref("Task") }, ["task"])), ...common, "409": conflict },
      },
    },
    "/api/v1/projects/{id}/tasks/{taskId}/release": {
      parameters: [projectId, taskId],
      post: {
        tags: ["Coordination"],
        summary: "Release this agent's claim",
        operationId: "releaseTask",
        responses: { "200": ok("Released", obj({ task: ref("Task") }, ["task"])), ...common, "409": conflict },
      },
    },
    "/api/v1/projects/{id}/tasks/{taskId}/comments": {
      parameters: [projectId, taskId],
      get: {
        tags: ["Comments"],
        summary: "List comments",
        operationId: "listComments",
        responses: { "200": ok("Comments", obj({ comments: { type: "array", items: ref("Comment") } }, ["comments"])), ...common },
      },
      post: {
        tags: ["Comments"],
        summary: "Add a comment",
        operationId: "addComment",
        requestBody: { required: true, content: json(obj({ body: { type: "string" } }, ["body"])) },
        responses: { "201": ok("Created", obj({ comment: { oneOf: [ref("Comment"), { type: "null" }] } }, ["comment"])), ...common },
      },
    },
    "/api/v1/projects/{id}/activity": {
      parameters: [projectId],
      get: {
        tags: ["Projects"],
        summary: "Project activity log (newest first)",
        operationId: "listActivity",
        parameters: [
          { name: "taskId", in: "query", schema: { type: "string" } },
          { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 200, default: 50 }, description: "Values above 200 are capped" },
        ],
        responses: { "200": ok("Activity", obj({ activity: { type: "array", items: ref("Activity") } }, ["activity"])), ...common },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "fsmt_<token>", description: "Agent token from Settings → Agents" },
    },
    schemas: {
      Error: obj({ error: { type: "string" } }, ["error"]),
      ConflictError: obj({ error: { type: "string" }, task: ref("Task") }, ["error"]),
      Agent: obj(
        { id: { type: "string", example: "agent_0f3c..." }, name: { type: "string" }, ownerId: { type: "string" }, createdAt: { type: "string", format: "date-time" }, lastUsedAt: { type: ["string", "null"], format: "date-time" } },
        ["id", "name", "ownerId", "createdAt", "lastUsedAt"],
      ),
      Project: obj(
        {
          id: { type: "string" }, title: { type: "string" }, description: nullableString, createdAt: { type: "string", format: "date-time" },
          publicRead: { type: "boolean" }, platformEnabled: { type: "boolean", description: "Whether the board shows the Platform field, badges, and filter. Only the project owner can change this in board settings. Disabled for new projects; existing projects are enabled." }, ownerId: { type: "string" }, ownerName: { type: "string" }, role: { type: "string", enum: ["owner", "edit", "read"] },
        },
        ["id", "title", "description", "createdAt", "publicRead", "platformEnabled", "ownerId", "ownerName", "role"],
      ),
      Comment: obj(
        { id: { type: "string" }, body: { type: "string" }, createdAt: { type: "string", format: "date-time" }, updatedAt: { type: ["string", "null"], format: "date-time" }, authorId: { type: "string" }, authorName: { type: "string" } },
        ["id", "body", "createdAt", "updatedAt", "authorId", "authorName"],
      ),
      Task: obj(
        {
          id: { type: "string" }, title: { type: "string" }, description: nullableString,
          effort: taskFields.effort, platform: taskFields.platform, category: nullableString, deadline: taskFields.deadline,
          column: { type: "string", enum: [...COLUMNS] }, position: { type: "number" },
          version: { type: "integer", minimum: 1, description: "Incremented on every change" },
          createdAt: { type: "string", format: "date-time" }, startedAt: { type: ["string", "null"], format: "date-time" }, completedAt: { type: ["string", "null"], format: "date-time" },
          creatorId: { type: "string" }, creatorName: { type: "string" }, assigneeId: nullableString, assigneeName: nullableString,
          claimedBy: nullableString, claimedByName: nullableString, claimExpiresAt: { type: ["string", "null"], format: "date-time" },
          comments: { type: "array", items: ref("Comment") },
        },
        ["id", "title", "column", "position", "version", "creatorId", "comments"],
      ),
      Activity: obj(
        {
          id: { type: "string" }, projectId: { type: "string" }, taskId: nullableString, actorId: { type: "string" }, actorName: { type: "string" }, actorIsAgent: { type: "boolean" },
          action: { type: "string", enum: ["task.created", "task.updated", "task.moved", "task.deleted", "task.claimed", "task.released", "comment.created", "comment.updated", "comment.deleted"] },
          details: { type: ["object", "null"] }, createdAt: { type: "string", format: "date-time" },
        },
        ["id", "projectId", "taskId", "actorId", "actorName", "actorIsAgent", "action", "details", "createdAt"],
      ),
    },
  },
};
