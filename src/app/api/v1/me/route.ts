import { NextResponse, type NextRequest } from "next/server";
import { requireAgent } from "@/lib/api-auth";

export async function GET(request: NextRequest) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ agent: auth.agent });
}
