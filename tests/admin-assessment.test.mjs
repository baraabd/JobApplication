import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Run the real admin and applicant handlers against SQLite. These fixtures are
// synthetic; no deployed assessment or runtime administrator is involved.
const require = createRequire(import.meta.url);
const source = path => readFile(new URL(path, import.meta.url), "utf8");
const moduleUrl = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const compile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const questions = JSON.parse(await source("../lib/assessment-data/questions.json"));
const key = JSON.parse(await source("../lib/assessment-private/answer-key.json"));
const database = new DatabaseSync(":memory:");
database.exec(await source("../drizzle/0001_glamorous_khan.sql"));
for (const file of (await readdir(new URL("../drizzle", import.meta.url))).filter(name => /^000[23]_.*\.sql$/.test(name)).sort()) database.exec(await source(`../drizzle/${file}`));
const context = { request: null, queries: [], env: { RECRUITMENT_ADMIN_USER_IDS: undefined, DB: {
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
} } };
globalThis.__elvoranceAdminAssessmentTest = context;
const authUrl = moduleUrl(`export async function getChatGPTUser() { const h = globalThis.__elvoranceAdminAssessmentTest.request.headers; const userId = h.get('oai-authenticated-user-id'); const email = h.get('oai-authenticated-user-email'); return userId && email ? {userId,email,displayName:'مراجع اختبار',fullName:'مراجع اختبار'} : null; }`);
const envUrl = moduleUrl("export const env = globalThis.__elvoranceAdminAssessmentTest.env;");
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
const phoneUrl = moduleUrl(compile(await source("../lib/phone.ts"))
  .replace(/from "(libphonenumber-js(?:\/[^\"]+)?)"/g, (_, name) => `from "${pathToFileURL(require.resolve(name)).href}"`));
const executionContextUrl = moduleUrl(compile(await source("../lib/request-execution-context.ts")));
const assessmentUrl = moduleUrl(compile(await source("../lib/assessment-server.ts"))
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`)
  .replace('from "@/app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`)
  .replace('from "./assessment-domain"', `from "${domainUrl}"`)
  .replace('from "./assessment-notifications"', `from "${notificationsUrl}"`)
  .replace('from "./request-execution-context"', `from "${executionContextUrl}"`)
  .replace('from "./phone"', `from "${phoneUrl}"`)
  .replace('import answerKey from "./assessment-private/answer-key.json";', `const answerKey = ${JSON.stringify(key)};`));
const applicantHandlers = await import(assessmentUrl);
const adminHandlers = await import(moduleUrl(compile(await source("../lib/admin-assessment-server.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`)
  .replace('from "./reviewer-auth"', `from "${reviewerUrl}"`)
  .replace('from "./assessment-server"', `from "${assessmentUrl}"`)
  .replace('from "./assessment-domain"', `from "${domainUrl}"`)
  .replace('from "./phone"', `from "${phoneUrl}"`)
  .replace('import answerKey from "./assessment-private/answer-key.json";', `const answerKey = ${JSON.stringify(key)};`)));

const ids = {
  a: "11111111-1111-4111-8111-111111111111",
  b: "22222222-2222-4222-8222-222222222222",
  draft: "33333333-3333-4333-8333-333333333333",
  missing: "44444444-4444-4444-8444-444444444444",
};
const previousMode = process.env.NODE_ENV;
after(() => { if (previousMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousMode; database.close(); });

function seed(id, owner, fullName, status, region, submittedAt, partial = false) {
  const answers = Object.fromEntries(questions.questions.map(question => {
    const correct = key.answers.find(item => item.questionId === question.id)?.correct;
    return [question.id, correct ?? [question.options[0]?.id ?? "a"]];
  }));
  answers.q45 = ["c"];
  answers.q46 = ["sat", "mon"];
  answers.q47 = { sat: ["s09", "s11"], mon: ["s14"] };
  if (partial) {
    for (const question of questions.questions.filter(item => item.stage === "company")) delete answers[question.id];
    answers.q08 = ["a"]; // A timed-out, incomplete multi-select is not exact-set correct.
  }
  const now = submittedAt ?? "2026-01-01T12:00:00.000Z";
  const score = status === "submitted" ? domain.calculateAssessmentScore(answers, key) : null;
  database.prepare(`INSERT INTO assessments
    (id, owner_id, full_name, email, status, answers_json, stages_json, primary_region,
     alternative_regions_json, grade_json, confirmation, submitted_at, consent_at,
     content_version, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, owner, fullName, `${owner}@example.test`, status, JSON.stringify(answers),
      JSON.stringify(domain.newAssessmentStages()), region, JSON.stringify(["s03"]),
      score ? JSON.stringify(score) : null, status === "submitted" ? `ELV-TEST-${owner}` : null,
      submittedAt, now, questions.version, now, now, 1);
}

beforeEach(() => {
  process.env.NODE_ENV = "test";
  context.env.RECRUITMENT_ADMIN_USER_IDS = "reviewer-a";
  context.queries = [];
  database.exec("DELETE FROM assessments");
  seed(ids.a, "applicant-a", "ليلى الحسن", "submitted", "s01", "2026-01-02T12:00:00.000Z");
  seed(ids.b, "applicant-b", "أحمد 100%_المبيعات", "submitted", "s02", "2026-01-03T12:00:00.000Z", true);
  seed(ids.draft, "applicant-draft", "طلب غير مكتمل", "draft", "s01", null);
  database.prepare("UPDATE assessments SET phone_e164 = ?, phone_country = ? WHERE id = ?").run("+963944123456", "SY", ids.a);
});

async function call(handler, { identity = "reviewer-a", query = "", id = ids.a, email } = {}) {
  const headers = {};
  if (identity) { headers["oai-authenticated-user-id"] = identity; headers["oai-authenticated-user-email"] = email ?? `${identity}@example.test`; }
  const request = new Request(`https://admin.test/api/admin/assessments${query}`, { headers });
  context.request = request;
  const response = await (adminHandlers[handler] ?? applicantHandlers[handler])(request, { params: Promise.resolve({ id }) });
  return { status: response.status, data: await response.json(), headers: response.headers };
}

test("admin access fails closed and denies unauthenticated/non-admin records before any DB lookup", async () => {
  for (const identity of [null, "applicant-a", "reviewer-a-extra"]) {
    const expected = identity === null ? 401 : 403;
    assert.equal((await call("listAdminAssessments", { identity })).status, expected);
    assert.equal((await call("getAdminAssessment", { identity })).status, expected);
    assert.equal((await call("getAdminAssessment", { identity, id: "invalid" })).status, expected);
  }
  assert.equal(context.queries.length, 0);
  assert.equal((await call("getAdminAssessmentAccess", { identity: null })).status, 401);
  assert.deepEqual((await call("getAdminAssessmentAccess", { identity: "applicant-a" })).data.canReview, false);
  context.env.RECRUITMENT_ADMIN_USER_IDS = undefined;
  assert.equal((await call("listAdminAssessments")).status, 403);
  assert.equal((await call("getAdminAssessmentAccess")).data.canReview, false);
  context.env.RECRUITMENT_ADMIN_USER_IDS = "reviewer-a@example.test";
  assert.equal((await call("listAdminAssessments", { email: "reviewer-a@example.test" })).status, 403, "email is never an administrator identity");
  context.env.RECRUITMENT_ADMIN_USER_IDS = "*";
  assert.equal((await call("listAdminAssessments")).status, 403, "wildcard does not grant a role");
  assert.equal(context.queries.length, 0);
});

test("exact CSV IDs grant access; local reviewer fallback is restricted to unconfigured development", async () => {
  context.env.RECRUITMENT_ADMIN_USER_IDS = " reviewer-b, reviewer-a , ";
  const access = await call("getAdminAssessmentAccess");
  assert.equal(access.status, 200);
  assert.equal(access.data.canReview, true);
  assert.equal(access.headers.get("cache-control"), "private, no-store");
  assert.equal((await call("getAdminAssessmentAccess", { identity: "reviewer-b" })).data.canReview, true);
  assert.equal((await call("getAdminAssessmentAccess", { identity: "reviewer" })).data.canReview, false);
  context.env.RECRUITMENT_ADMIN_USER_IDS = undefined;
  assert.equal((await call("getAdminAssessmentAccess", { identity: "local-reviewer" })).data.canReview, false);
  process.env.NODE_ENV = "development";
  assert.equal((await call("getAdminAssessmentAccess", { identity: null })).data.canReview, true);
  assert.equal((await call("getAdminAssessmentAccess", { identity: "applicant-a" })).data.canReview, false);
  context.env.RECRUITMENT_ADMIN_USER_IDS = "reviewer-a";
  assert.equal((await call("listAdminAssessments", { identity: null })).status, 403);
});

test("inbox lists submitted cross-applicant records with bounded stable pagination and decoded salary", async () => {
  const first = await call("listAdminAssessments", { query: "?pageSize=1" });
  assert.equal(first.status, 200);
  assert.deepEqual(first.data.pagination, { page: 1, pageSize: 1, total: 2, totalPages: 2 });
  assert.equal(first.data.assessments[0].id, ids.b);
  assert.equal(first.data.assessments[0].weeklyHours, 6);
  assert.match(first.data.assessments[0].salaryLabel, /١٧٬٥٠٠/);
  assert.doesNotMatch(JSON.stringify(first.data.assessments), /owner_id|answers|correctOptionIds/);
  const second = await call("listAdminAssessments", { query: "?page=2&pageSize=1" });
  assert.equal(second.data.assessments[0].id, ids.a);
  assert.equal((await call("listAdminAssessments", { query: "?page=3&pageSize=1" })).data.assessments.length, 0);
  const all = await call("listAdminAssessments");
  assert.equal(all.data.assessments.some(item => item.id === ids.draft), false);
});

test("search, region and score filters share counts and treat wildcard/injection text literally", async () => {
  for (const query of ["ليلى", "APPLICANT-A@EXAMPLE.TEST", "ELV-TEST-applicant-a"]) {
    const result = await call("listAdminAssessments", { query: `?q=${encodeURIComponent(query)}` });
    assert.equal(result.data.pagination.total, 1);
    assert.equal(result.data.assessments[0].id, ids.a);
  }
  for (const query of ["%", "_"]) {
    const result = await call("listAdminAssessments", { query: `?q=${encodeURIComponent(query)}` });
    assert.equal(result.data.pagination.total, 1);
    assert.equal(result.data.assessments[0].id, ids.b);
  }
  assert.equal((await call("listAdminAssessments", { query: `?q=${encodeURIComponent("%' OR 1=1 --")}` })).data.pagination.total, 0);
  assert.equal((await call("listAdminAssessments", { query: "?region=s02" })).data.assessments[0].id, ids.b);
  assert.equal((await call("listAdminAssessments", { query: "?minScore=70" })).data.pagination.total, 2, "score threshold is inclusive");
  const highScore = await call("listAdminAssessments", { query: "?minScore=70.01&region=s01" });
  assert.equal(highScore.data.pagination.total, 1);
  assert.equal(highScore.data.assessments[0].id, ids.a);
  assert.equal((await call("listAdminAssessments", { query: "?minScore=100&region=s02" })).data.pagination.total, 0);
});

test("admin phone contacts survive list/detail and search accepts international, local and Arabic digit forms", async () => {
  for (const query of ["+963944123456", "00963 944 123 456", "0944123456", "(٠٩٤٤) ١٢٣-٤٥٦", "۹۴۴۱۲۳۴۵۶", "944123456", "\u200e+963 944 123 456\u200f"]) {
    const result = await call("listAdminAssessments", { query: `?q=${encodeURIComponent(query)}` });
    assert.equal(result.status, 200, query);
    assert.equal(result.data.pagination.total, 1, query);
    assert.equal(result.data.assessments[0].id, ids.a, query);
    assert.equal(result.data.assessments[0].phone, "+963944123456");
    assert.equal(result.data.assessments[0].phoneCountry, "SY");
  }
  const detail = await call("getAdminAssessment", { id: ids.a });
  assert.equal(detail.data.application.phone, "+963944123456");
  assert.equal(detail.data.application.phoneCountry, "SY");
  const legacy = await call("getAdminAssessment", { id: ids.b });
  assert.equal(legacy.data.application.phone, null);
  assert.equal(legacy.data.application.phoneCountry, null);
  assert.equal(legacy.data.application.email, "applicant-b@example.test");
  database.prepare("UPDATE assessments SET email = '' WHERE id = ?").run(ids.a);
  const noEmail = await call("listAdminAssessments", { query: "?q=944123456" });
  assert.equal(noEmail.data.assessments[0].email, "");
  assert.equal(noEmail.data.assessments[0].phone, "+963944123456");
  assert.equal((await call("getAdminAssessment", { identity: "applicant-b", id: ids.a })).status, 403);
});

test("invalid pagination, filters and IDs are rejected; even admins cannot inspect drafts", async () => {
  for (const query of ["?page=0", "?page=-1", "?page=1.1", "?page=NaN", "?page=1000001", "?page=9007199254740993", "?pageSize=0", "?pageSize=51", "?region=s19", "?minScore=-1", "?minScore=101", "?minScore=Infinity", "?minScore=1e2", `?q=${"x".repeat(161)}`]) {
    assert.equal((await call("listAdminAssessments", { query })).status, 422, query);
  }
  assert.equal((await call("getAdminAssessment", { id: "' OR 1=1 --" })).status, 422);
  assert.equal(context.queries.length, 0, "invalid inputs never reach SQLite");
  assert.equal((await call("getAdminAssessment", { id: ids.draft })).status, 404);
  assert.equal((await call("getAdminAssessment", { id: ids.missing })).status, 404);
});

test("authorized detail decodes all 60 questions with admin-only exact-set grading and version guard", async () => {
  const detail = await call("getAdminAssessment", { id: ids.b });
  assert.equal(detail.status, 200);
  assert.equal(detail.data.contentMatchesCurrent, true);
  assert.equal(detail.data.application.fullName, "أحمد 100%_المبيعات");
  assert.equal(detail.data.questions.length, 60);
  assert.equal(detail.data.questions.filter(item => item.grading !== null).length, 26);
  assert.equal(detail.data.questions.find(item => item.id === "q08").grading.isCorrect, false);
  assert.deepEqual(detail.data.questions.find(item => item.id === "q08").grading.correctOptionIds, key.answers.find(item => item.questionId === "q08").correct);
  assert.equal(detail.data.questions.find(item => item.id === "q11").grading, null);
  assert.equal(detail.data.questions.find(item => item.id === "q57").grading, null);
  assert.match(detail.data.questions.find(item => item.id === "q57").selectedLabels[0], /١٧٬٥٠٠/);
  const availability = detail.data.questions.find(item => item.id === "q47").selectedLabels;
  assert.equal(availability.length, 2);
  assert.match(availability[0], /السبت/);
  assert.match(availability[0], /٠٩:٠٠–١١:٠٠/);
  assert.equal(detail.headers.get("cache-control"), "private, no-store");

  const own = await call("getAssessment", { identity: "applicant-b" });
  assert.equal(own.status, 200);
  assert.equal(own.data.application.id, ids.b);
  assert.equal(own.data.application.score.total, detail.data.application.score.total);
  assert.doesNotMatch(JSON.stringify(own.data), /correctOptionIds|correctLabels|questions|grading/);
  assert.equal((await call("getAssessment", { identity: "other-applicant" })).data.application, null);

  database.prepare("UPDATE assessments SET content_version = ? WHERE id = ?").run("historical-version", ids.b);
  const historical = await call("getAdminAssessment", { id: ids.b });
  assert.equal(historical.data.contentMatchesCurrent, false);
  assert.deepEqual(historical.data.questions, []);
  assert.deepEqual(historical.data.application.score, detail.data.application.score, "saved grade is not recalculated using a different content version");
  assert.equal((await call("listAdminAssessments")).data.assessments[0].salaryLabel, null);
});
