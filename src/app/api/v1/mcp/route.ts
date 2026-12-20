import { NextResponse, type NextRequest } from "next/server";
import { requireAgent } from "@/lib/api-auth";
import { getDb } from "@/lib/db";
import { handleMcpRequest } from "@/lib/mcp";

export async function POST(request: NextRequest) {
  const auth = await requireAgent(request);
  if (!auth.ok) return auth.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    );
  }

  const outcome = await handleMcpRequest(getDb(), auth.agent, payload);
  if (outcome.status === 202) {
    return new NextResponse(null, { status: 202 });
  }
  return NextResponse.json(outcome.body, { status: 200 });
}

export async function GET() {
  return NextResponse.json(
    { error: "Method Not Allowed. Use POST for stateless MCP Streamable HTTP." },
    { status: 405, headers: { Allow: "POST" } },
  );
}

export async function DELETE() {
  return NextResponse.json(
    { error: "Method Not Allowed. This MCP endpoint is stateless." },
    { status: 405, headers: { Allow: "POST" } },
  );
}
