import { createHash, randomBytes, randomUUID } from "node:crypto";
import { AGENT_PREFIX } from "./domain";

export const AGENT_TOKEN_PREFIX = "fsmt_";

export function generateAgentId(): string {
  return `${AGENT_PREFIX}${randomUUID().replaceAll("-", "")}`;
}

export function generateAgentToken(): string {
  return `${AGENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function isAgentTokenFormat(token: string): boolean {
  return token.startsWith(AGENT_TOKEN_PREFIX) && token.length >= AGENT_TOKEN_PREFIX.length + 16;
}

export function extractBearerToken(authorizationHeader: string | null): string | null {
  if (!authorizationHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  if (!match) return null;
  return match[1] ?? null;
}
