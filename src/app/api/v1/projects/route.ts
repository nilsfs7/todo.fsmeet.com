import { NextResponse, type NextRequest } from "next/server";
import { requireAgent } from "@/lib/api-auth";
import { listVisibleProjects } from "@/lib/data";
import { getDb } from "@/lib/db";

export async function GET(request: NextRequest) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  const visible = await listVisibleProjects(getDb(), auth.agent.id);
  const projects = [...visible.owned, ...visible.shared, ...visible.publicBoards];
  return NextResponse.json({ projects });
}
