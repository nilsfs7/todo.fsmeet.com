import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { openApiSpec } from "./openapi";

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

test("OpenAPI spec documents every /api/v1 REST route", () => {
  const root = path.join(process.cwd(), "src", "app");
  const routes = routeFiles(path.join(root, "api", "v1"))
    .map((f) => "/" + path.relative(root, path.dirname(f)).split(path.sep).join("/"))
    .map((p) => p.replace(/\[(\w+)\]/g, "{$1}"))
    .filter((p) => p !== "/api/v1/mcp")
    .sort();
  assert.deepEqual(Object.keys(openApiSpec.paths).sort(), routes);
});
