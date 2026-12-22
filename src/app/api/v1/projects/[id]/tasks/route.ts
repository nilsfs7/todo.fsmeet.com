import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, optionalString, readJsonBody, requireAgent } from "@/lib/api-auth";
import { createTask, getTask, listTasks } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId } = await context.params;
  const sp = request.nextUrl.searchParams;
  const claimedRaw = sp.get("claimed");
  let claimed: boolean | null = null;
  if (claimedRaw === "true") claimed = true;
  else if (claimedRaw === "false") claimed = false;
  else if (claimedRaw !== null) {
    return NextResponse.json({ error: "claimed must be true or false." }, { status: 422 });
  }

  const result = await listTasks(getDb(), projectId, auth.agent.id, {
    column: sp.get("column"),
    assigneeId: sp.get("assignee"),
    category: sp.get("category"),
    platform: sp.get("platform"),
    claimed,
  });
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ tasks: result.value });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId } = await context.params;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  if (typeof body.title !== "string") {
    return NextResponse.json({ error: "Title is required." }, { status: 422 });
  }

  const created = await createTask(getDb(), projectId, auth.agent.id, {
    title: body.title,
    description: optionalString(body.description),
    effort: optionalString(body.effort),
    platform: optionalString(body.platform),
    category: optionalString(body.category),
    deadline: optionalString(body.deadline),
    assigneeId: optionalString(body.assigneeId),
  });
  if (!created.ok) return errorResponse(created);

  const task = await getTask(getDb(), projectId, auth.agent.id, created.value);
  if (!task.ok) return errorResponse(task);
  return NextResponse.json({ task: task.value }, { status: 201 });
}
