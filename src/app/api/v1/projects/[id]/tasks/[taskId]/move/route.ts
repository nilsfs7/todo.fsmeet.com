import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, parseExpectedVersion, readJsonBody, requireAgent } from "@/lib/api-auth";
import { moveTask } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function POST(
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
  if (typeof body.column !== "string") {
    return NextResponse.json({ error: "column is required." }, { status: 422 });
  }
  if (body.position !== undefined && typeof body.position !== "number") {
    return NextResponse.json({ error: "position must be a number." }, { status: 422 });
  }

  const result = await moveTask(getDb(), projectId, auth.agent.id, taskId, {
    column: body.column,
    position: body.position,
    expectedVersion,
  });
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ task: result.value });
}
