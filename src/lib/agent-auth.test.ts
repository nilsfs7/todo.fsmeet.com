import assert from "node:assert/strict";
import test from "node:test";
import {
  AGENT_TOKEN_PREFIX,
  extractBearerToken,
  generateAgentId,
  generateAgentToken,
  hashAgentToken,
  isAgentTokenFormat,
} from "./agent-auth";
import { AGENT_PREFIX, isAgentId, isValidUsername } from "./domain";

test("generateAgentId produces valid agent_ prefixed ids", () => {
  const id = generateAgentId();
  assert.equal(id.startsWith(AGENT_PREFIX), true);
  assert.equal(isAgentId(id), true);
  assert.equal(isValidUsername(id), true);
  assert.notEqual(id, generateAgentId());
});

test("generateAgentToken and hashAgentToken work deterministically", () => {
  const token = generateAgentToken();
  assert.equal(token.startsWith(AGENT_TOKEN_PREFIX), true);
  assert.equal(isAgentTokenFormat(token), true);
  assert.equal(isAgentTokenFormat("wrong_prefix_1234567890123456"), false);
  assert.equal(isAgentTokenFormat("fsmt_short"), false);

  const hash1 = hashAgentToken(token);
  const hash2 = hashAgentToken(token);
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
  assert.notEqual(hash1, hashAgentToken(generateAgentToken()));
});

test("extractBearerToken parses Authorization header", () => {
  assert.equal(extractBearerToken("Bearer fsmt_abc123"), "fsmt_abc123");
  assert.equal(extractBearerToken("bearer   fsmt_abc123  "), "fsmt_abc123");
  assert.equal(extractBearerToken("Basic abc"), null);
  assert.equal(extractBearerToken("Bearer "), null);
  assert.equal(extractBearerToken(null), null);
});
