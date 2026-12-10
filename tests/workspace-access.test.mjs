import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Exercise the real manual-workspace routes with synthetic identities and a
// local D1-compatible SQLite adapter. Public visitors must not receive recruiter
// capabilities merely by signing in; reviewer records still remain owner-scoped.
const require = createRequire(import.meta.url);
const source = path => readFile(new URL(path, import.meta.url), "utf8");
const moduleUrl = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const compile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const database = new DatabaseSync(":memory:");
database.exec("PRAGMA foreign_keys = ON");
database.exec(await source("../drizzle/0000_lyrical_katie_power.sql"));
const context = { request: null, queries: [], env: { RECRUITMENT_ADMIN_USER_IDS: "reviewer-a,reviewer-b" } };
context.env.DB = {
  prepare(sql) {
    context.queries.push(sql);
    let parameters = [];
    return {
      bind(...values) { parameters = values; return this; },
      async first() { return database.prepare(sql).get(...parameters) ?? null; },
      runSync() { const result = database.prepare(sql).run(...parameters); return { success: true, meta: { changes: Number(result.changes) } }; },
      async run() { return this.runSync(); },
      async all() { return { results: database.prepare(sql).all(...parameters) }; },
    };
  },
  async batch(statements) {
    database.exec("BEGIN");
    try { const results = statements.map(statement => statement.runSync()); database.exec("COMMIT"); return results; }
    catch (error) { database.exec("ROLLBACK"); throw error; }
  },
};
globalThis.__elvoranceWorkspaceAccessTest = context;
const authUrl = moduleUrl(`export async function getChatGPTUser() { const h = globalThis.__elvoranceWorkspaceAccessTest.request.headers; const userId = h.get('oai-authenticated-user-id'); const email = h.get('oai-authenticated-user-email'); return userId && email ? {userId,email,displayName:'مراجع اختبار',fullName:'مراجع اختبار'} : null; }`);
const envUrl = moduleUrl("export const env = globalThis.__elvoranceWorkspaceAccessTest.env;");
const domainUrl = moduleUrl(compile(await source("../lib/domain.ts")));
const domain = await import(domainUrl);
const serverUrl = moduleUrl(compile(await source("../lib/server.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "../app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./domain"', `from "${domainUrl}"`));
const reviewerUrl = moduleUrl(compile(await source("../lib/reviewer-auth.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`));
const validationUrl = moduleUrl(compile(await source("../lib/validation.ts"))
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`)
  .replace('from "./domain"', `from "${domainUrl}"`));
const demoUrl = moduleUrl(compile(await source("../lib/demo.ts")));
const routes = Object.fromEntries(await Promise.all([
  ["workspace", "workspace"], ["create", "candidates"], ["candidate", "candidates/[id]"],
  ["criteria", "criteria"], ["demo", "demo"], ["export", "export"],
].map(async ([name, path]) => [name, await import(moduleUrl(compile(await source(`../app/api/${path}/route.ts`))
  .replace('from "@/lib/reviewer-auth"', `from "${reviewerUrl}"`)
  .replace('from "@/lib/server"', `from "${serverUrl}"`)
  .replace('from "@/lib/domain"', `from "${domainUrl}"`)
  .replace('from "@/lib/validation"', `from "${validationUrl}"`)
  .replace('from "@/lib/demo"', `from "${demoUrl}"`)))])));
const originalMode = process.env.NODE_ENV;
after(() => {
  if (originalMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalMode;
  database.close();
});
beforeEach(() => {
  process.env.NODE_ENV = "test";
  context.env.RECRUITMENT_ADMIN_USER_IDS = "reviewer-a,reviewer-b";
  context.queries = [];
  database.exec("DELETE FROM candidate_notes; DELETE FROM candidates; DELETE FROM criteria_settings; DELETE FROM idempotency_keys; DELETE FROM audit_events;");
});
const candidate = {
  fullName: "مرشح تجريبي للمراجعة", city: "حلب", phone: "+963944123456",
  experience: 2, availability: "متاح فورًا", consent: true,
};
async function call(route, method = "GET", input, { identity = "reviewer-a", id = "missing", origin = "https://workspace.test", query = "" } = {}) {
  const headers = {};
  if (identity) { headers["oai-authenticated-user-id"] = identity; headers["oai-authenticated-user-email"] = `${identity}@example.test`; }
  if (input !== undefined) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const request = new Request(`https://workspace.test/api/${route}${query}`, { method, headers, body: input === undefined ? undefined : JSON.stringify(input) });
  context.request = request;
  const response = await routes[route][method](request, { params: Promise.resolve({ id }) });
  const content = await response.text();
  return { status: response.status, headers: response.headers, data: response.headers.get("content-type")?.includes("application/json") ? JSON.parse(content) : content };
}
const actions = [
  ["workspace", "GET"], ["create", "POST", candidate],
  ["candidate", "GET"], ["candidate", "PATCH", { version: 1, summary: "تحديث اختبار" }],
  ["candidate", "DELETE", { version: 1 }],
  ["criteria", "PUT", { criteria: domain.DEFAULT_CRITERIA }],
  ["demo", "POST", { action: "seed" }], ["export", "GET"],
];

test("all recruiter routes reject anonymous and ordinary signed-in visitors before querying storage", async () => {
  for (const identity of [null, "applicant-a", "reviewer-a-extra"]) {
    for (const [route, method, input] of actions) {
      const response = await call(route, method, input, { identity });
      assert.equal(response.status, identity === null ? 401 : 403, `${method} ${route} for ${identity}`);
      assert.equal(response.data.code, identity === null ? "AUTH_REQUIRED" : "ADMIN_REQUIRED");
    }
  }
  context.env.RECRUITMENT_ADMIN_USER_IDS = undefined;
  for (const [route, method, input] of actions) assert.equal((await call(route, method, input)).status, 403, `${method} ${route} must fail closed`);
  assert.equal(context.queries.length, 0, "unauthorized requests must perform no SQL or data mutation");
});

test("authorized reviewers retain manual workflows and cannot read or change another reviewer's workspace", async () => {
  const first = await call("create", "POST", candidate);
  assert.equal(first.status, 201);
  const ownId = first.data.candidate.id;
  const second = await call("create", "POST", { ...candidate, fullName: "ملف خاص بالمراجع الآخر" }, { identity: "reviewer-b" });
  assert.equal(second.status, 201);
  const otherId = second.data.candidate.id;
  const workspace = await call("workspace");
  assert.equal(workspace.status, 200);
  assert.deepEqual(workspace.data.candidates.map(item => item.id), [ownId]);
  assert.equal(workspace.headers.get("cache-control"), "private, no-store");
  assert.equal((await call("candidate", "GET", undefined, { id: otherId })).status, 404);
  assert.equal((await call("candidate", "PATCH", { version: 1, fullName: "تعديل غير مسموح" }, { id: otherId })).status, 404);
  assert.equal((await call("candidate", "DELETE", { version: 1 }, { id: otherId })).status, 404);
  assert.equal(database.prepare("SELECT full_name FROM candidates WHERE id = ?").get(otherId).full_name, "ملف خاص بالمراجع الآخر");

  const changed = await call("candidate", "PATCH", { version: 1, summary: "متابعة مع المرشح بعد المراجعة" }, { id: ownId });
  assert.equal(changed.status, 200);
  assert.equal(changed.data.candidate.version, 2);
  assert.equal((await call("candidate", "GET", undefined, { id: ownId })).data.candidate.summary, "متابعة مع المرشح بعد المراجعة");
  assert.equal((await call("criteria", "PUT", { criteria: domain.DEFAULT_CRITERIA })).status, 200);
  const seeded = await call("demo", "POST", { action: "seed" });
  assert.equal(seeded.status, 200);
  assert.equal(seeded.data.candidates.filter(item => item.isDemo).length, 6);
  assert.equal(seeded.data.candidates.some(item => item.id === otherId), false);
  const exported = await call("export");
  assert.equal(exported.status, 200);
  assert.match(exported.data, /مرشح تجريبي للمراجعة/);
  assert.doesNotMatch(exported.data, /ملف خاص بالمراجع الآخر/);
  assert.equal((await call("candidate", "DELETE", { version: 2 }, { id: ownId })).status, 200);
  assert.ok(database.prepare("SELECT id FROM candidates WHERE id = ?").get(otherId));
});

test("reviewer authorization does not bypass same-origin mutation protection", async () => {
  for (const [route, method, input] of actions.filter(([, method]) => method !== "GET")) {
    const response = await call(route, method, input, { origin: "https://foreign.test" });
    assert.equal(response.status, 403, `${method} ${route}`);
    assert.equal(response.data.code, "ORIGIN_REJECTED");
  }
  assert.equal(context.queries.length, 0);
});
