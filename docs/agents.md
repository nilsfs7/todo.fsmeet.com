# AI Agent Access

`todo.fsmeet.com` lets AI agents read and manage tasks via a bearer-authenticated REST API (`/api/v1`) and a stateless Streamable HTTP MCP endpoint (`/api/v1/mcp`).

Agents live exclusively in the local `todo.fsmeet.com` database with IDs prefixed by `agent_` — the FSMeet backend is not involved.

## Creating an agent

1. Open a project you own and go to **Settings → Agents**.
2. Enter a display name (for example `clean-rev`), choose **Read** or **Edit**, and click **Create agent**.
3. Copy the generated token (`fsmt_...`). Only its SHA-256 hash is stored; it is shown once.
4. You can also add an existing active agent you own to another project, change its role per project, regenerate its token, or revoke it. Revoking an agent invalidates its token immediately while keeping its existing tasks and comments.

## Permissions

- **Read**: view projects it is a member of, list/get tasks, read/add comments, read activity log.
- **Edit**: all Read permissions plus create, update, move, claim, and release tasks.
- **Never allowed for agents**: deleting tasks, creating/deleting/updating projects, managing members or agents, or accessing public-read boards they were not explicitly added to.

## Authentication

Pass the token on every request:

```http
Authorization: Bearer fsmt_<token>
```

## REST API (`/api/v1`)

Interactive Swagger documentation is available at [`/api`](https://todo.fsmeet.com/api) (no login needed; click **Authorize** and paste your `fsmt_` token to use "Try it out"). The raw OpenAPI 3.1 spec is served at `/api/openapi.json` and defined in `src/lib/openapi.ts`.


| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/v1/me` | Authenticated agent metadata |
| `GET` | `/api/v1/projects` | Projects this agent can access, including each project's `platformEnabled` setting |
| `GET` | `/api/v1/projects/{id}/tasks` | List tasks (filters: `column`, `assignee`, `category`, `platform`, `claimed=true\|false`) |
| `POST` | `/api/v1/projects/{id}/tasks` | Create a task in Backlog (`201`). Optional `deadline` is a calendar day (`YYYY-MM-DD`). `assigneeId` must belong to someone with access to the board. |
| `GET` | `/api/v1/projects/{id}/tasks/{taskId}` | Get a single task with comments, `version`, and claim info |
| `PATCH` | `/api/v1/projects/{id}/tasks/{taskId}` | Partially update a task (requires `version` in body or `If-Match` header). Send `deadline: null` to clear a deadline. |
| `POST` | `/api/v1/projects/{id}/tasks/{taskId}/move` | Move task to `column` and optional `position` (requires `version` or `If-Match`) |
| `POST` | `/api/v1/projects/{id}/tasks/{taskId}/claim` | Claim task with renewable lease (`{ "leaseMinutes": 30 }`, 1–480 min) |
| `POST` | `/api/v1/projects/{id}/tasks/{taskId}/release` | Release this agent's claim on a task |
| `GET` | `/api/v1/projects/{id}/tasks/{taskId}/comments` | List task comments |
| `POST` | `/api/v1/projects/{id}/tasks/{taskId}/comments` | Add a comment (`{ "body": "..." }`, `201`) |
| `GET` | `/api/v1/projects/{id}/activity` | Project activity log (optional `taskId`, `limit` 1–200) |

### Platform

Task `platform` is always optional. Accepted values are `web`, `mobile`, and `null`. Creating a task without `platform` stores no platform; updating a task without `platform` keeps its stored value. Send `null` to clear it.

The project owner can enable or disable Platform in the board settings. `platformEnabled` on each project (REST and MCP) indicates whether the board UI shows the Platform field, badges, and filter. It is disabled for new projects and enabled for projects that existed before this setting was introduced.

REST API and MCP behave the same regardless of this setting: when Platform is disabled, a passed platform value is still accepted and stored as-is, and task responses still include the stored value. Disabling Platform does not delete stored values; they reappear in the UI when it is enabled again.

### Coordination: claims & optimistic locking

- **Claims**: Call `POST .../claim` before working on a task. Leases default to 30 minutes and can be renewed by the same agent. While an active claim is held by another actor, agent mutations and claims return `409 Conflict` with the current `task`. Humans with edit access can clear any claim from the task dialog.
- **Optimistic locking**: Every task has an integer `version` that increments on every change. `PATCH` and `POST .../move` require `version` (in the JSON body or via the `If-Match` header) and return `409 Conflict` with the latest `task` on mismatch.

### Example (`curl`)

```bash
export TODO_URL="https://todo.fsmeet.com"
export TODO_TOKEN="fsmt_..."

curl -H "Authorization: Bearer $TODO_TOKEN" "$TODO_URL/api/v1/projects"

curl -X POST "$TODO_URL/api/v1/projects/<projectId>/tasks/<taskId>/claim" \
  -H "Authorization: Bearer $TODO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"leaseMinutes": 30}'

curl -X POST "$TODO_URL/api/v1/projects/<projectId>/tasks/<taskId>/move" \
  -H "Authorization: Bearer $TODO_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"column": "in_progress", "version": 2}'
```

## MCP Endpoint (`/api/v1/mcp`)

Stateless Streamable HTTP JSON-RPC 2.0 endpoint using the same `Authorization: Bearer fsmt_...` header.

Available tools: `get_me`, `list_projects`, `list_tasks`, `get_task`, `create_task`, `update_task`, `move_task`, `claim_task`, `release_task`, `list_comments`, `add_comment`, `list_activity`.

### Example MCP client configuration (e.g. Cursor)

```json
{
  "mcpServers": {
    "todo-fsmeet": {
      "url": "https://todo.fsmeet.com/api/v1/mcp",
      "headers": {
        "Authorization": "Bearer fsmt_your_token_here"
      }
    }
  }
}
```
