import { NextResponse, type NextRequest } from "next/server";
import {
  errorResponse,
  optionalString,
  parseExpectedVersion,
  readJsonBody,
  requireAgent,
} from "@/lib/api-auth";
import { getTask, patchTask } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;
  const result = await getTask(getDb(), projectId, auth.agent.id, taskId);
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ task: result.value });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const expectedVersion = parseExpectedVersion(request, body);
  if (expectedVersion === null) {
    return NextResponse.json(
      { error: "version (in body) or If-Match header is required." },
      { status: 422 },
    );
  }

  const result = await patchTask(
    getDb(),
    projectId,
    auth.agent.id,
    taskId,
    {
      title: typeof body.title === "string" ? body.title : undefined,
      description: optionalString(body.description),
      effort: optionalString(body.effort),
      platform: optionalString(body.platform),
      category: optionalString(body.category),
      deadline: optionalString(body.deadline),
      assigneeId: optionalString(body.assigneeId),
    },
    { expectedVersion },
  );
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ task: result.value });
}
