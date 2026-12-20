import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, requireAgent } from "@/lib/api-auth";
import { claimTask } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; taskId: string }> },
) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const { id: projectId, taskId } = await context.params;

  let leaseMinutes: number | undefined;
  const rawText = await request.text();
  if (rawText.trim()) {
    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: "Invalid JSON body." }, { status: 422 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Request body must be a JSON object." }, { status: 422 });
    }
    const rawLease = (body as Record<string, unknown>).leaseMinutes;
    if (rawLease !== undefined) {
      if (typeof rawLease !== "number") {
        return NextResponse.json({ error: "leaseMinutes must be an integer." }, { status: 422 });
      }
      leaseMinutes = rawLease;
    }
  }

  const result = await claimTask(getDb(), projectId, auth.agent.id, taskId, { leaseMinutes });
  if (!result.ok) return errorResponse(result);
  return NextResponse.json({ task: result.value });
}
