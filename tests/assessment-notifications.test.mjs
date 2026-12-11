import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Real submission/admin code and SQLite transactions, with an in-process HTTP
// transport double. No request reaches Resend or any real email recipient.
const require = createRequire(import.meta.url);
const source = path => readFile(new URL(path, import.meta.url), "utf8");
const moduleUrl = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const compile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const questions = JSON.parse(await source("../lib/assessment-data/questions.json"));
const key = JSON.parse(await source("../lib/assessment-private/answer-key.json"));
const database = new DatabaseSync(":memory:");
database.exec(await source("../drizzle/0001_glamorous_khan.sql"));
const notificationMigrations = (await readdir(new URL("../drizzle", import.meta.url))).filter(name => /^0002_.*\.sql$/.test(name));
assert.equal(notificationMigrations.length, 1, "the notification feature has one additive migration");
database.exec(await source(`../drizzle/${notificationMigrations[0]}`));
for (const file of (await readdir(new URL("../drizzle", import.meta.url))).filter(name => /^0003_.*\.sql$/.test(name))) database.exec(await source(`../drizzle/${file}`));
const context = { request: null, queries: [], deliveries: [], env: {}, transport: null };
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
globalThis.__elvoranceNotificationTest = context;
const authUrl = moduleUrl(`export async function getChatGPTUser() { const h = globalThis.__elvoranceNotificationTest.request.headers; const userId = h.get('oai-authenticated-user-id'); const email = h.get('oai-authenticated-user-email'); return userId && email ? {userId,email,displayName:'اختبار الإشعارات',fullName:'اختبار الإشعارات'} : null; }`);
const envUrl = moduleUrl("export const env = globalThis.__elvoranceNotificationTest.env;");
const oldDomainUrl = moduleUrl(compile(await source("../lib/domain.ts")));
const serverUrl = moduleUrl(compile(await source("../lib/server.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "../app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./domain"', `from "${oldDomainUrl}"`));
const reviewerUrl = moduleUrl(compile(await source("../lib/reviewer-auth.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`));
const domainUrl = moduleUrl(compile(await source("../lib/assessment-domain.ts"))
  .replace('import questionData from "./assessment-data/questions.json";', `const questionData = ${JSON.stringify(questions)};`));
const domain = await import(domainUrl);
const notificationsUrl = moduleUrl(compile(await source("../lib/assessment-notifications.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`));
const notifications = await import(notificationsUrl);
const executionContextUrl = moduleUrl(compile(await source("../lib/request-execution-context.ts")));
const executionContext = await import(executionContextUrl);
const phoneUrl = moduleUrl(compile(await source("../lib/phone.ts"))
  .replace(/from ['"](libphonenumber-js(?:\/[^'"]+)?)['"]/g, (_, specifier) => `from "${pathToFileURL(require.resolve(specifier)).href}"`));
const assessmentUrl = moduleUrl(compile(await source("../lib/assessment-server.ts"))
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`)
  .replace('from "@/app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`)
  .replace('from "./assessment-domain"', `from "${domainUrl}"`)
  .replace('from "./phone"', `from "${phoneUrl}"`)
  .replace('from "./assessment-notifications"', `from "${notificationsUrl}"`)
  .replace('from "./request-execution-context"', `from "${executionContextUrl}"`)
  .replace('import answerKey from "./assessment-private/answer-key.json";', `const answerKey = ${JSON.stringify(key)};`));
const assessment = await import(assessmentUrl);
const adminNotifications = await import(moduleUrl(compile(await source("../lib/admin-notification-server.ts"))
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`)
  .replace('from "./server"', `from "${serverUrl}"`)
  .replace('from "./reviewer-auth"', `from "${reviewerUrl}"`)
  .replace('from "./assessment-notifications"', `from "${notificationsUrl}"`)));

const originalFetch = globalThis.fetch;
const originalMode = process.env.NODE_ENV;
globalThis.fetch = async (url, init) => {
  context.deliveries.push({ url: String(url), headers: new Headers(init?.headers), body: String(init?.body), signal: init?.signal });
  return context.transport(url, init);
};
after(() => {
  globalThis.fetch = originalFetch;
  if (originalMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalMode;
  database.close();
});
beforeEach(() => {
  process.env.NODE_ENV = "test";
  database.exec("DELETE FROM assessment_email_notifications; DELETE FROM assessments;");
  Object.assign(context.env, {
    RECRUITMENT_ADMIN_USER_IDS: "reviewer-a",
    RESEND_API_KEY: "test_provider_key_not_a_real_secret",
    RECRUITMENT_EMAIL_FROM: "notifications@elvorance.test",
    RECRUITMENT_ADMIN_EMAIL: "admin@example.test",
    RECRUITMENT_SITE_URL: "https://elvorance.test",
  });
  context.deliveries = [];
  context.queries = [];
  context.transport = async () => Response.json({ id: "provider-test-message" });
});

function readyApplication({ owner = "applicant-a", name = "سارة <اختبار> & تدريب", status = "draft", complete = true } = {}) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const answers = Object.fromEntries(questions.questions.map(question => [question.id, key.answers.find(item => item.questionId === question.id)?.correct ?? [question.options[0]?.id ?? "a"]]));
  answers.q45 = ["c"];
  answers.q46 = ["sat", "mon"];
  answers.q47 = { sat: ["s09", "s11"], mon: ["s14"] };
  answers.q57 = ["a"];
  answers.q60 = ["a"];
  const stages = domain.newAssessmentStages();
  if (complete) for (const stage of Object.keys(stages)) stages[stage] = { startedAt: now, deadlineAt: null, completedAt: stage === "final" && status === "draft" ? null : now, expired: false };
  database.prepare(`INSERT INTO assessments
    (id, owner_id, full_name, email, status, answers_json, stages_json, primary_region,
     alternative_regions_json, grade_json, confirmation, submitted_at, consent_at,
     content_version, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, 's01', '[]', ?, ?, ?, ?, ?, ?, ?, 1)`)
    .run(id, owner, name, `${owner}@example.test`, status, JSON.stringify(answers), JSON.stringify(stages),
      status === "submitted" ? JSON.stringify(domain.calculateAssessmentScore(answers, key)) : null,
      status === "submitted" ? "ELV-HISTORICAL" : null, status === "submitted" ? now : null,
      now, questions.version, now, now);
  if (status === "draft") database.prepare("UPDATE assessments SET phone_e164 = ?, phone_country = ?, email = '' WHERE id = ?").run("+963944123456", "SY", id);
  return { id, owner, name, version: 1 };
}

async function call(handler, input, { identity = "applicant-a", origin = "https://notifications.test" } = {}) {
  const headers = {};
  if (identity) { headers["oai-authenticated-user-id"] = identity; headers["oai-authenticated-user-email"] = `${identity}@example.test`; }
  if (input !== undefined) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const request = new Request("https://notifications.test/api/assessment/submit", { method: input === undefined ? "GET" : "POST", headers, body: input === undefined ? undefined : JSON.stringify(input) });
  context.request = request;
  const fn = assessment[handler] ?? adminNotifications[handler];
  const response = await fn(request);
  return { status: response.status, data: await response.json(), headers: response.headers };
}

const notification = id => database.prepare("SELECT * FROM assessment_email_notifications WHERE assessment_id = ?").get(id);
const persistedApplication = id => database.prepare("SELECT * FROM assessments WHERE id = ?").get(id);

test("only a valid new submission atomically queues one notification and sends the minimal protected link", async () => {
  const incomplete = readyApplication({ owner: "incomplete", complete: false });
  assert.equal((await call("submitAssessment", { version: 1, confirmed: true }, { identity: incomplete.owner })).status, 422);
  assert.equal(notification(incomplete.id), undefined);
  assert.equal(context.deliveries.length, 0);

  const app = readyApplication();
  const response = await call("submitAssessment", { version: 1, confirmed: true });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.application.status, "submitted");
  assert.equal(response.data.application.email, "", "admin notification does not require an applicant email");
  assert.equal(response.data.application.phone, "+963944123456");
  assert.equal(context.deliveries.length, 1);
  assert.equal(notification(app.id).status, "accepted");
  const delivered = context.deliveries[0];
  const payload = JSON.parse(delivered.body);
  assert.equal(delivered.url, "https://api.resend.com/emails");
  assert.equal(delivered.headers.get("authorization"), "Bearer test_provider_key_not_a_real_secret");
  assert.ok(delivered.headers.get("idempotency-key"));
  assert.ok(delivered.signal, "the provider request is bounded by an abort signal");
  assert.deepEqual(payload.to, ["admin@example.test"]);
  assert.equal(payload.from, "notifications@elvorance.test");
  assert.match(payload.text, /سارة/);
  assert.ok(payload.text.includes(response.data.application.confirmation));
  assert.ok(payload.text.includes(`https://elvorance.test/admin?application=${app.id}`));
  assert.ok(!delivered.body.includes("https://notifications.test"), "the request Host must not select the email link origin");
  assert.ok(!delivered.body.includes("q01") && !delivered.body.includes("grade_json") && !delivered.body.includes("answers_json"));
  if (payload.html) assert.ok(!payload.html.includes("<اختبار>"), "candidate names must be escaped in HTML");

  const replay = await call("submitAssessment", { version: 1, confirmed: true });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.application.confirmation, response.data.application.confirmation);
  assert.equal(context.deliveries.length, 1, "a submitted receipt replay does not send again");
  assert.equal(database.prepare("SELECT COUNT(*) AS total FROM assessment_email_notifications").get().total, 1);
});

test("notification enqueue failure rolls back the submission rather than losing an event", async () => {
  const app = readyApplication();
  database.exec("CREATE TEMP TRIGGER reject_notification BEFORE INSERT ON assessment_email_notifications BEGIN SELECT RAISE(ABORT, 'test outbox failure'); END;");
  try {
    const response = await call("submitAssessment", { version: 1, confirmed: true });
    assert.equal(response.status, 500);
    assert.equal(persistedApplication(app.id).status, "draft");
    assert.equal(persistedApplication(app.id).confirmation, null);
    assert.equal(persistedApplication(app.id).version, 1);
    assert.equal(notification(app.id), undefined);
    assert.equal(context.deliveries.length, 0);
  } finally { database.exec("DROP TRIGGER reject_notification"); }
});

test("missing provider configuration preserves a queued event and never pretends an email was accepted", async () => {
  context.env.RESEND_API_KEY = undefined;
  context.env.RECRUITMENT_EMAIL_FROM = undefined;
  const app = readyApplication();
  const response = await call("submitAssessment", { version: 1, confirmed: true });
  assert.equal(response.status, 200);
  assert.equal(response.data.application.status, "submitted");
  assert.equal(notification(app.id).status, "pending");
  assert.equal(notification(app.id).attempts, 0);
  assert.equal(notification(app.id).payload_json, null);
  assert.equal(context.deliveries.length, 0);
  const status = await call("getAdminNotifications", undefined, { identity: "reviewer-a" });
  assert.equal(status.status, 200);
  assert.equal(status.data.configured, false);
  assert.equal(status.data.canRetry, false);
  assert.equal(status.data.counts.pending, 1);
  assert.equal(status.data.counts.accepted, 0);
  assert.ok(status.data.missingConfig.includes("RESEND_API_KEY"));
  assert.ok(status.data.missingConfig.includes("RECRUITMENT_EMAIL_FROM"));
  assert.equal(status.data.recipient, "admin@example.test");
  assert.ok(!JSON.stringify(status.data).includes("test_provider_key_not_a_real_secret"));
});

test("transport failure preserves the receipt and retry cooldown before reusing the frozen payload and key", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const app = readyApplication();
  context.transport = async () => { throw new Error("simulated connection failure with sensitive diagnostic"); };
  const response = await call("submitAssessment", { version: 1, confirmed: true });
  assert.equal(response.status, 200);
  assert.equal(response.data.application.status, "submitted");
  assert.equal(notification(app.id).status, "failed");
  assert.equal(notification(app.id).attempts, 1);
  assert.ok(!notification(app.id).last_error?.includes("sensitive diagnostic"));
  const original = context.deliveries[0];
  assert.equal((await notifications.notificationStatus()).canRetry, false);
  assert.equal((await call("retryAdminNotifications", {}, { identity: "reviewer-a" })).data.processed, 0);
  const replay = await call("submitAssessment", { version: 1, confirmed: true });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.application.confirmation, response.data.application.confirmation);
  assert.equal(notification(app.id).attempts, 1, "candidate replays cannot bypass the retry cooldown");
  assert.equal(context.deliveries.length, 1);
  Object.assign(context.env, { RECRUITMENT_EMAIL_FROM: "changed@elvorance.test", RECRUITMENT_ADMIN_EMAIL: "changed@example.test", RECRUITMENT_SITE_URL: "https://changed.test" });
  context.transport = async () => Response.json({ id: "retry-message" });
  t.mock.timers.tick(59_999);
  assert.equal((await call("retryAdminNotifications", {}, { identity: "reviewer-a" })).data.processed, 0);
  t.mock.timers.tick(1);
  assert.equal((await notifications.notificationStatus()).canRetry, true);
  const retry = await call("retryAdminNotifications", {}, { identity: "reviewer-a" });
  assert.equal(retry.status, 200, JSON.stringify(retry.data));
  assert.equal(retry.data.processed, 1);
  assert.equal(retry.data.accepted, 1);
  assert.equal(context.deliveries.length, 2);
  assert.equal(context.deliveries[1].body, original.body);
  assert.equal(context.deliveries[1].headers.get("idempotency-key"), original.headers.get("idempotency-key"));
  assert.equal(notification(app.id).status, "accepted");
  assert.equal(notification(app.id).provider_message_id, "retry-message");
  assert.equal(persistedApplication(app.id).confirmation, response.data.application.confirmation);
  assert.equal((await call("retryAdminNotifications", {}, { identity: "reviewer-a" })).data.processed, 0);
  assert.equal(context.deliveries.length, 2);
});

test("atomic claims prevent concurrent duplicate delivery and a prior attempt outside the safety window needs review", async () => {
  context.env.RESEND_API_KEY = undefined;
  const app = readyApplication();
  await call("submitAssessment", { version: 1, confirmed: true });
  context.env.RESEND_API_KEY = "test_provider_key_not_a_real_secret";
  let begin; let release;
  const entered = new Promise(resolve => { begin = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  context.transport = async () => { begin(); await held; return Response.json({ id: "concurrent-message" }); };
  const first = notifications.dispatchAssessmentNotification(app.id);
  await entered;
  try {
    const second = await notifications.dispatchAssessmentNotification(app.id);
    assert.equal(second.processed, false);
    assert.equal(context.deliveries.length, 1);
  } finally { release(); }
  assert.equal((await first).outcome, "accepted");

  const old = readyApplication({ owner: "old-attempt" });
  context.transport = async () => { throw new Error("unknown delivery result"); };
  await call("submitAssessment", { version: 1, confirmed: true }, { identity: old.owner });
  const oldTime = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  database.prepare("UPDATE assessment_email_notifications SET first_attempt_at = ?, last_attempt_at = ?, lease_expires_at = NULL WHERE assessment_id = ?").run(oldTime, oldTime, old.id);
  const deliveriesBefore = context.deliveries.length;
  const stale = await notifications.dispatchAssessmentNotification(old.id);
  assert.equal(stale.outcome, "needs_review");
  assert.equal(notification(old.id).status, "needs_review");
  assert.equal(context.deliveries.length, deliveriesBefore);
});

test("simultaneous submissions produce one receipt and one delivery; historical submitted rows are not backfilled", async () => {
  const app = readyApplication();
  const responses = await Promise.all([
    call("submitAssessment", { version: 1, confirmed: true }),
    call("submitAssessment", { version: 1, confirmed: true }),
  ]);
  assert.deepEqual(responses.map(response => response.status), [200, 200]);
  assert.equal(responses[0].data.application.confirmation, responses[1].data.application.confirmation);
  assert.equal(notification(app.id).status, "accepted");
  assert.equal(context.deliveries.length, 1);
  const historical = readyApplication({ owner: "historical", status: "submitted" });
  const response = await call("submitAssessment", { version: 1, confirmed: true }, { identity: historical.owner });
  assert.equal(response.status, 200);
  assert.equal(notification(historical.id), undefined);
  assert.equal(context.deliveries.length, 1);
});

test("notification retry enforces admin permission and bounded batches without letting cooling failures block pending events", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  for (const identity of [null, "applicant-a", "reviewer-a-extra"]) {
    context.queries = [];
    const get = await call("getAdminNotifications", undefined, { identity });
    const post = await call("retryAdminNotifications", {}, { identity });
    assert.equal(get.status, identity ? 403 : 401);
    assert.equal(post.status, identity ? 403 : 401);
    assert.equal(context.queries.length, 0, "authorization precedes reading the queue");
    assert.equal(context.deliveries.length, 0);
  }
  assert.equal((await call("retryAdminNotifications", {}, { identity: "reviewer-a", origin: "https://foreign.test" })).status, 403);
  assert.equal((await call("retryAdminNotifications", { to: "attacker@example.test" }, { identity: "reviewer-a" })).status, 422);
  context.transport = async () => { throw new Error("temporary provider outage"); };
  for (let i = 0; i < 4; i++) {
    const app = readyApplication({ owner: `cooling-${i}` });
    assert.equal((await call("submitAssessment", { version: 1, confirmed: true }, { identity: app.owner })).status, 200);
    t.mock.timers.tick(1);
  }
  context.env.RESEND_API_KEY = undefined;
  for (let i = 0; i < 5; i++) {
    const app = readyApplication({ owner: `batch-${i}` });
    assert.equal((await call("submitAssessment", { version: 1, confirmed: true }, { identity: app.owner })).status, 200);
    t.mock.timers.tick(1);
  }
  context.env.RESEND_API_KEY = "test_provider_key_not_a_real_secret";
  context.transport = async () => Response.json({ id: "provider-test-message" });
  const response = await call("retryAdminNotifications", {}, { identity: "reviewer-a" });
  assert.equal(response.status, 200);
  assert.equal(response.data.processed, 4);
  assert.equal(response.data.accepted, 4);
  assert.equal(response.data.counts.pending, 1);
  assert.equal(response.data.counts.accepted, 4);
  assert.equal(response.data.counts.failed, 4);
  assert.equal(context.deliveries.length, 8);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
});

test("Workers registers a bounded notification task and returns the committed receipt before the provider responds", async () => {
  const app = readyApplication();
  let enter; let release;
  const entered = new Promise(resolve => { enter = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  context.transport = async () => { enter(); await held; return Response.json({ id: "background-message" }); };
  const background = [];
  const workerContext = {
    waitUntil(task) {
      assert.equal(this, workerContext, "waitUntil keeps its Workers method receiver");
      background.push(task);
    },
  };
  const responsePromise = executionContext.runWithRequestExecutionContext(workerContext,
    () => call("submitAssessment", { version: 1, confirmed: true }));
  let response;
  void responsePromise.then(result => { response = result; });
  await entered;
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.ok(response, "the receipt must return while the provider promise is still held");
    assert.equal(response.status, 200);
    assert.equal(response.data.application.status, "submitted");
    assert.equal(response.data.application.confirmation, persistedApplication(app.id).confirmation);
    assert.equal(notification(app.id).status, "sending");
    assert.equal(background.length, 1);
  } finally {
    release();
    await responsePromise;
    await Promise.all(background);
  }
  assert.equal(notification(app.id).status, "accepted");
  assert.equal(notification(app.id).provider_message_id, "background-message");
  assert.equal(context.deliveries.length, 1);
});

test("a context that cannot register background work safely awaits the attempt instead", async () => {
  const app = readyApplication();
  let enter; let release;
  const entered = new Promise(resolve => { enter = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  context.transport = async () => { enter(); await held; return Response.json({ id: "fallback-message" }); };
  let settled = false;
  const responsePromise = executionContext.runWithRequestExecutionContext({ waitUntil() { throw new Error("context unavailable"); } },
    () => call("submitAssessment", { version: 1, confirmed: true }));
  void responsePromise.then(() => { settled = true; });
  await entered;
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(settled, false, "the fallback never abandons an unregistered send");
    assert.equal(persistedApplication(app.id).status, "submitted");
  } finally { release(); }
  assert.equal((await responsePromise).status, 200);
  assert.equal(notification(app.id).status, "accepted");
});

test("the six-second provider timeout aborts transport and preserves the successful application receipt", async t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const app = readyApplication();
  let enter;
  const entered = new Promise(resolve => { enter = resolve; });
  context.transport = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    enter();
  });
  const responsePromise = call("submitAssessment", { version: 1, confirmed: true });
  await entered;
  const originalReceipt = persistedApplication(app.id).confirmation;
  t.mock.timers.tick(5_999);
  assert.equal(context.deliveries[0].signal.aborted, false);
  t.mock.timers.tick(1);
  const response = await responsePromise;
  assert.equal(context.deliveries[0].signal.aborted, true);
  assert.equal(response.status, 200);
  assert.equal(response.data.application.confirmation, originalReceipt);
  assert.equal(notification(app.id).status, "failed");
  assert.equal(notification(app.id).last_error, "PROVIDER_TIMEOUT");
  assert.equal(notification(app.id).lease_token, null);
  assert.equal(notification(app.id).attempts, 1);
  assert.equal((await notifications.notificationStatus()).canRetry, false);
});
