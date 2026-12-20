import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, readJsonBody, requireAgent } from "@/lib/api-auth";
import { addComment, listComments } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;
  const result = await listComments(getDb(), projectId, auth.agent.id, taskId);
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ comments: result.value });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;
  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  if (typeof parsed.body.body !== "string") {
    return NextResponse.json({ error: "body is required." }, { status: 422 });
  }

  const created = await addComment(getDb(), projectId, auth.agent.id, taskId, parsed.body.body);
  if (!created.ok) return errorResponse(created);

  const comments = await listComments(getDb(), projectId, auth.agent.id, taskId);
  if (!comments.ok) return errorResponse(comments);
  const comment = comments.value.find((c) => c.id === created.value) ?? null;
  return NextResponse.json({ comment }, { status: 201 });
}
