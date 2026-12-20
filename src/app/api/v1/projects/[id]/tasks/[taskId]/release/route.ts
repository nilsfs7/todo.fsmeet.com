import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireAgent } from "@/lib/api-auth";
import { releaseTask } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;
  const result = await releaseTask(getDb(), projectId, auth.agent.id, taskId);
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ task: result.value });
}
