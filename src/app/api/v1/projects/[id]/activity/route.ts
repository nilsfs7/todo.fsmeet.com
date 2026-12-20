import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireAgent } from "@/lib/api-auth";
import { listProjectActivity } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId } = await context.params;
  const sp = request.nextUrl.searchParams;
  const limitRaw = sp.get("limit");
  let limit: number | undefined;
  if (limitRaw !== null) {
    const parsed = Number(limitRaw);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return NextResponse.json({ error: "limit must be a positive integer." }, { status: 422 });
    }
    limit = parsed;
  }

  const result = await listProjectActivity(getDb(), projectId, auth.agent.id, {
    taskId: sp.get("taskId"),
    limit,
  });
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ activity: result.value });
}
