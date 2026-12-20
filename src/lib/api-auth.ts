import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { extractBearerToken } from "./agent-auth";
import { authenticateAgentToken, type ErrorCode, type Result } from "./data";
import { getDb } from "./db";
import type { AuthenticatedAgent } from "./types";

export async function requireAgent(
  request: NextRequest,
): Promise<{ ok: true; agent: AuthenticatedAgent } | { ok: false; response: NextResponse }> {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Missing or invalid Authorization header." }, { status: 401 }),
    };
  }
  const agent = await authenticateAgentToken(getDb(), token);
  if (!agent) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid or revoked agent token." }, { status: 401 }),
    };
  }
  return { ok: true, agent };
}

export function statusForErrorCode(code?: ErrorCode): number {
  switch (code) {
    case "unauthorized":
      return 401;
    case "forbidden":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
      return 409;
    case "validation":
    default:
      return 422;
  }
}

export function errorResponse(result: Extract<Result<unknown>, { ok: false }>): NextResponse {
  const body: Record<string, unknown> = { error: result.error };
  if (result.current) body.task = result.current;
  return NextResponse.json(body, { status: statusForErrorCode(result.code) });
}

export async function readJsonBody(
  request: NextRequest,
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return {
        ok: false,
        response: NextResponse.json({ error: "Request body must be a JSON object." }, { status: 422 }),
      };
    }
    return { ok: true, body: raw as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body." }, { status: 422 }),
    };
  }
}

export function parseExpectedVersion(
  request: NextRequest,
  body: Record<string, unknown>,
): number | null {
  if (typeof body.version === "number" && Number.isInteger(body.version) && body.version >= 1) {
    return body.version;
  }
  const ifMatch = request.headers.get("if-match");
  if (ifMatch) {
    const cleaned = ifMatch.trim().replace(/^W\//i, "").replace(/^"|"$/g, "");
    const parsed = Number(cleaned);
    if (Number.isInteger(parsed) && parsed >= 1) return parsed;
  }
  return null;
}

export function optionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return typeof value === "string" ? value : undefined;
}
