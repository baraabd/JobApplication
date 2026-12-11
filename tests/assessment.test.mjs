import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import ts from "typescript";

// Exercise the actual route logic against SQLite using a minimal D1 interface.
// No production network, artificial wait, or persisted user record is involved.
const require = createRequire(import.meta.url);
const source = path => readFile(new URL(path, import.meta.url), "utf8");
const moduleUrl = text => "data:text/javascript;base64," + Buffer.from(text).toString("base64");
const compile = text => ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const questions = JSON.parse(await source("../lib/assessment-data/questions.json"));
const key = JSON.parse(await source("../lib/assessment-private/answer-key.json"));
const database = new DatabaseSync(":memory:");
database.exec(await source("../drizzle/0001_glamorous_khan.sql"));
for (const file of (await readdir(new URL("../drizzle", import.meta.url))).filter(name => /^000[23]_.*\.sql$/.test(name))) database.exec(await source(`../drizzle/${file}`));
const context = { request: null, DB: {
  prepare(sql) {
    let parameters = [];
    return {
      bind(...values) { parameters = values; return this; },
      async first() { return database.prepare(sql).get(...parameters) ?? null; },
      runSync() { const outcome = database.prepare(sql).run(...parameters); return { success: true, meta: { changes: Number(outcome.changes) } }; },
      async run() { return this.runSync(); },
      async all() { return { results: database.prepare(sql).all(...parameters) }; },
    };
  },
  async batch(statements) {
    database.exec("BEGIN");
    try { const results = statements.map(statement => statement.runSync()); database.exec("COMMIT"); return results; }
    catch (error) { database.exec("ROLLBACK"); throw error; }
  },
} };
globalThis.__elvoranceAssessmentTest = context;
const authUrl = moduleUrl(`export async function getChatGPTUser() { const h = globalThis.__elvoranceAssessmentTest.request.headers; const userId = h.get('oai-authenticated-user-id'); const email = h.get('oai-authenticated-user-email'); return userId && email ? {userId,email,displayName:'مرشح اختبار',fullName:'مرشح اختبار'} : null; }`);
const envUrl = moduleUrl("export const env = { DB: globalThis.__elvoranceAssessmentTest.DB };");
const oldDomainUrl = moduleUrl(compile(await source("../lib/domain.ts")));
const serverUrl = moduleUrl(compile(await source("../lib/server.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "../app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./domain"', `from "${oldDomainUrl}"`));
const domainUrl = moduleUrl(compile(await source("../lib/assessment-domain.ts"))
  .replace('import questionData from "./assessment-data/questions.json";', `const questionData = ${JSON.stringify(questions)};`));
const domain = await import(domainUrl);
const notificationsUrl = moduleUrl(compile(await source("../lib/assessment-notifications.ts"))
  .replace('from "cloudflare:workers"', `from "${envUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`));
const phoneUrl = moduleUrl(compile(await source("../lib/phone.ts"))
  .replace(/from ['"](libphonenumber-js(?:\/[^'"]+)?)['"]/g, (_, specifier) => `from "${pathToFileURL(require.resolve(specifier)).href}"`));
const executionContextUrl = moduleUrl(compile(await source("../lib/request-execution-context.ts")));
const handlers = await import(moduleUrl(compile(await source("../lib/assessment-server.ts"))
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`)
  .replace('from "@/app/chatgpt-auth"', `from "${authUrl}"`)
  .replace('from "./server"', `from "${serverUrl}"`)
  .replace('from "./assessment-domain"', `from "${domainUrl}"`)
  .replace('from "./phone"', `from "${phoneUrl}"`)
  .replace('from "./assessment-notifications"', `from "${notificationsUrl}"`)
  .replace('from "./request-execution-context"', `from "${executionContextUrl}"`)
  .replace('import answerKey from "./assessment-private/answer-key.json";', `const answerKey = ${JSON.stringify(key)};`)));

async function call(handler, input, { identity = "applicant-a", origin = "https://assessment.test", cfCountry, countryHeader } = {}) {
  const headers = {};
  if (identity) { headers["oai-authenticated-user-id"] = identity; headers["oai-authenticated-user-email"] = `${identity}@example.test`; }
  if (countryHeader) headers["cf-ipcountry"] = countryHeader;
  if (input !== undefined) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  const request = new Request("https://assessment.test/api/assessment", { method: input === undefined ? "GET" : "POST", headers, body: input === undefined ? undefined : JSON.stringify(input) });
  if (cfCountry !== undefined) Object.defineProperty(request, "cf", { value: { country: cfCountry } });
  context.request = request;
  const response = await handlers[handler](request);
  return { status: response.status, data: await response.json() };
}
function stageAnswers(stageId) {
  return Object.fromEntries(questions.questions.filter(question => question.stage === stageId).map(question => {
    const correct = key.answers.find(answer => answer.questionId === question.id)?.correct;
    return [question.id, correct ?? [question.options[0]?.id ?? "a"]];
  }));
}

test("server grading uses only the 26 knowledge and field questions with exact-set multiple choice", () => {
  const answers = Object.fromEntries(key.answers.map(answer => [answer.questionId, answer.correct]));
  assert.equal(domain.calculateAssessmentScore(answers, key).total, 100);
  assert.equal(domain.calculateAssessmentScore({ ...answers, q11: ["a"], q12: ["a"], q57: ["d"] }, key).total, 100);
  assert.equal(domain.calculateAssessmentScore({ ...answers, q08: ["a"] }, key).total, 97);
  assert.equal(domain.calculateAssessmentScore({ ...answers, q08: ["a", "b", "c"] }, key).total, 97);
  assert.equal(domain.calculateAssessmentScore({ ...answers, q08: ["a", "a"] }, key).total, 97);
});

test("dependent salary and availability answers never silently change meaning", () => {
  const old = { q45: ["a"], q57: ["a"], q46: ["sat", "sun"], q47: { sat: ["s09"], sun: ["s11"] } };
  const changed = domain.mergeAssessmentAnswers(old, { q45: ["c"], q46: ["sun"] });
  assert.equal(changed.q57, undefined);
  assert.deepEqual(changed.q47, { sun: ["s11"] });
  assert.equal(domain.weeklyAvailabilityHours(changed), 2);
  assert.throws(() => domain.mergeAssessmentAnswers({}, { q14: ["a", "f"] }), /مستقل/);
  assert.throws(() => domain.mergeAssessmentAnswers({}, { q99: ["a"] }), /غير معروفة/);
});

test("phone country hint uses edge metadata with a Syrian fallback and ignores caller country headers", async () => {
  const identity = "country-hint-applicant";
  assert.deepEqual((await call("getAssessment", undefined, { identity, cfCountry: "SE" })).data.countryHint, { country: "SE", source: "network" });
  assert.deepEqual((await call("getAssessment", undefined, { identity, cfCountry: "SY" })).data.countryHint, { country: "SY", source: "network" });
  assert.deepEqual((await call("getAssessment", undefined, { identity, cfCountry: "T1" })).data.countryHint, { country: "SY", source: "default" });
  assert.deepEqual((await call("getAssessment", undefined, { identity, countryHeader: "SE" })).data.countryHint, { country: "SY", source: "default" });
});

test("phone contact is required, normalized and editable while email is optional and independent of sign-in", async () => {
  const identity = "phone-applicant";
  const base = { consent: true, primaryRegion: "s01" };
  assert.equal((await call("createAssessment", base, { identity })).status, 422);
  assert.equal((await call("createAssessment", { ...base, phone: "0944123456" }, { identity })).status, 422);
  assert.equal((await call("createAssessment", { ...base, phone: "123", phoneCountry: "SY" }, { identity })).data.code, "INVALID_PHONE");
  assert.equal((await call("createAssessment", { ...base, phone: "+46701234567", phoneCountry: "SY" }, { identity })).data.code, "INVALID_PHONE");
  assert.equal((await call("createAssessment", { ...base, phone: "0944123456", phoneCountry: "SY", email: "bad email" }, { identity })).status, 422);
  assert.equal(database.prepare("SELECT COUNT(*) AS total FROM assessments WHERE owner_id = ?").get(identity).total, 0);

  let response = await call("createAssessment", { ...base, phone: "٠٩٤٤ ١٢٣ ٤٥٦", phoneCountry: "SY" }, { identity });
  assert.equal(response.status, 201, JSON.stringify(response.data));
  let app = response.data.application;
  assert.equal(app.phone, "+963944123456");
  assert.equal(app.phoneCountry, "SY");
  assert.equal(app.email, "", "the sign-in email must not become a contact email without applicant input");
  assert.equal(response.data.user.email, `${identity}@example.test`, "authentication identity is retained separately");
  assert.equal((await call("getAssessment", undefined, { identity })).data.application.phone, app.phone);
  assert.equal((await call("saveAssessment", { version: app.version, phone: "+46701234567" }, { identity })).status, 422);
  assert.equal((await call("saveAssessment", { version: app.version, phoneCountry: "SE" }, { identity })).status, 422);
  assert.equal((await call("saveAssessment", { version: app.version, email: "not-an-email" }, { identity })).status, 422);
  response = await call("saveAssessment", { version: app.version, phone: "070 123 45 67", phoneCountry: "SE", email: "  contact@example.test  " }, { identity });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  app = response.data.application;
  assert.equal(app.phone, "+46701234567");
  assert.equal(app.phoneCountry, "SE");
  assert.equal(app.email, "contact@example.test");
  assert.equal((await call("saveAssessment", { version: app.version - 1, phone: "0944123456", phoneCountry: "SY" }, { identity })).data.code, "VERSION_CONFLICT");
  response = await call("saveAssessment", { version: app.version, email: "   " }, { identity });
  app = response.data.application;
  assert.equal(app.email, "");
  assert.equal(app.phone, "+46701234567", "clearing optional email preserves the required phone");
  const stored = database.prepare("SELECT phone_e164, phone_country, email FROM assessments WHERE owner_id = ?").get(identity);
  assert.deepEqual({ ...stored }, { phone_e164: app.phone, phone_country: "SE", email: "" });
});

test("legacy drafts need a phone at submission while historical submitted receipts remain readable and immutable", async () => {
  const identity = "legacy-phone-applicant";
  let response = await call("createAssessment", { consent: true, phone: "0944123456", phoneCountry: "SY", primaryRegion: "s01" }, { identity });
  let app = response.data.application;
  // A legacy record receives NULLs from the additive migration, with all
  // assessment answers and receipt fields preserved.
  database.prepare("UPDATE assessments SET phone_e164 = NULL, phone_country = NULL, email = ? WHERE owner_id = ?").run("legacy@example.test", identity);
  response = await call("getAssessment", undefined, { identity });
  assert.equal(response.status, 200);
  assert.equal(response.data.application.phone, null);
  assert.equal(response.data.application.phoneCountry, null);
  assert.equal(response.data.application.email, "legacy@example.test");
  assert.equal((await call("submitAssessment", { version: app.version, confirmed: true }, { identity })).data.code, "PHONE_REQUIRED");
  assert.equal(database.prepare("SELECT COUNT(*) AS total FROM assessment_email_notifications WHERE assessment_id = ?").get(app.id).total, 0);
  app = (await call("saveAssessment", { version: app.version, phone: "0944123456", phoneCountry: "SY" }, { identity })).data.application;
  assert.equal(app.phone, "+963944123456");
  assert.equal(app.email, "legacy@example.test");

  const receipt = "ELV-LEGACY-UNCHANGED";
  database.prepare("UPDATE assessments SET phone_e164 = NULL, phone_country = NULL, status = 'submitted', confirmation = ?, submitted_at = ? WHERE owner_id = ?").run(receipt, "2026-11-24T12:00:00.000Z", identity);
  response = await call("submitAssessment", { version: 1, confirmed: true }, { identity });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  assert.equal(response.data.application.confirmation, receipt);
  assert.equal(response.data.application.phone, null);
  assert.equal(response.data.application.version, app.version);
  assert.equal((await call("saveAssessment", { version: app.version, phone: "0944123456", phoneCountry: "SY" }, { identity })).data.code, "ASSESSMENT_SUBMITTED");
  assert.equal(database.prepare("SELECT COUNT(*) AS total FROM assessment_email_notifications WHERE assessment_id = ?").get(app.id).total, 0);
});

test("authenticated persistent lifecycle preserves timers, validates transitions and submits exactly once", async () => {
  const previousMode = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  try {
    assert.equal((await call("getAssessment", undefined, { identity: null })).status, 401);
    assert.equal((await call("createAssessment", { consent: false, primaryRegion: "s01" })).status, 422);
    assert.equal((await call("createAssessment", { consent: true, phone: "0944123456", phoneCountry: "SY", primaryRegion: "s01" }, { origin: "https://foreign.test" })).status, 403);
    let response = await call("createAssessment", { consent: true, phone: "0944123456", phoneCountry: "SY", primaryRegion: "s01", alternativeRegions: ["s02"] });
    assert.equal(response.status, 201);
    let app = response.data.application;
    assert.equal((await call("createAssessment", { consent: true, phone: "0944123456", phoneCountry: "SY", primaryRegion: "s03" })).data.application.id, app.id);
    assert.equal((await call("getAssessment", undefined, { identity: "applicant-b" })).data.application, null);
    assert.equal((await call("changeAssessmentStage", { version: app.version, stageId: "field", action: "start" })).status, 422);
    response = await call("changeAssessmentStage", { version: app.version, stageId: "company", action: "start" });
    assert.equal(response.status, 200);
    app = response.data.application;
    const initialDeadline = app.stages.company.deadlineAt;
    assert.equal(Date.parse(initialDeadline) - Date.parse(app.stages.company.startedAt), 360000);
    const repeated = await call("changeAssessmentStage", { version: 1, stageId: "company", action: "start" });
    assert.equal(repeated.data.application.version, app.version);
    assert.equal(repeated.data.application.stages.company.deadlineAt, initialDeadline);
    assert.equal((await call("saveAssessment", { version: app.version, answers: { q01: ["invalid"] } })).status, 422);
    assert.equal((await call("saveAssessment", { version: app.version, answers: { q29: ["a"] } })).status, 422);
    response = await call("saveAssessment", { version: app.version, answers: { q08: ["a"] } });
    assert.equal(response.status, 200, "autosave may contain an incomplete choose-two answer");
    app = response.data.application;
    assert.equal((await call("changeAssessmentStage", { version: app.version, stageId: "company", action: "complete" })).status, 422);
    assert.equal((await call("saveAssessment", { version: 1, answers: { q01: ["b"] } })).status, 409);
    response = await call("saveAssessment", { version: app.version, answers: stageAnswers("company") });
    app = response.data.application;
    response = await call("changeAssessmentStage", { version: app.version, stageId: "company", action: "complete" });
    app = response.data.application;
    assert.equal(app.score, null, "answer feedback is not exposed during the assessment");
    assert.equal((await call("saveAssessment", { version: app.version, answers: { q01: ["a"] } })).data.code, "STAGE_LOCKED");

    for (const stageId of ["profile", "field", "schedule", "final"]) {
      response = await call("changeAssessmentStage", { version: app.version, stageId, action: "start" });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      app = response.data.application;
      const answers = stageAnswers(stageId);
      if (stageId === "schedule") {
        answers.q46 = ["sat", "sun", "mon", "tue", "wed", "thu"];
        answers.q47 = Object.fromEntries(answers.q46.map(day => [day, ["s09", "s11", "s14", "s16"]]));
      }
      response = await call("saveAssessment", { version: app.version, answers });
      assert.equal(response.status, 200, JSON.stringify(response.data));
      app = response.data.application;
      if (stageId !== "final") {
        response = await call("changeAssessmentStage", { version: app.version, stageId, action: "complete" });
        assert.equal(response.status, 200, JSON.stringify(response.data));
        app = response.data.application;
      }
    }
    assert.equal(app.weeklyHours, 48);
    response = await call("saveAssessment", { version: app.version, answers: { q45: ["c"] } });
    app = response.data.application;
    assert.equal(app.answers.q57, undefined);
    assert.equal((await call("submitAssessment", { version: app.version, confirmed: true })).status, 422);
    response = await call("saveAssessment", { version: app.version, answers: { q57: ["a"], q60: ["c"] } });
    app = response.data.application;
    assert.equal((await call("submitAssessment", { version: app.version, confirmed: true })).data.code, "SUBMISSION_CONFIRMATION_REQUIRED");
    response = await call("saveAssessment", { version: app.version, answers: { q60: ["a"] } });
    app = response.data.application;
    const versionBeforeSubmit = app.version;
    response = await call("submitAssessment", { version: app.version, confirmed: true });
    assert.equal(response.status, 200, JSON.stringify(response.data));
    app = response.data.application;
    assert.equal(app.status, "submitted");
    assert.equal(app.score.total, 100);
    assert.match(app.confirmation, /^ELV-\d{8}-[A-F0-9]{12}$/);
    const replay = await call("submitAssessment", { version: versionBeforeSubmit, confirmed: true });
    assert.equal(replay.data.application.confirmation, app.confirmation);
    assert.equal(replay.data.application.version, app.version);
    assert.equal((await call("getAssessment")).data.application.confirmation, app.confirmation);
    assert.equal((await call("saveAssessment", { version: app.version, answers: { q11: ["b"] } })).data.code, "ASSESSMENT_SUBMITTED");
    assert.equal((await call("getAssessment", undefined, { identity: "applicant-b" })).data.application, null);
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM assessments WHERE owner_id = ?").get("applicant-a").count, 1);
  } finally { if (previousMode === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = previousMode; }
});

test("expired timed phase locks saved answers across reload, cannot reset and permits progression", async () => {
  const identity = "expired-applicant";
  let response = await call("createAssessment", { consent: true, phone: "0944123456", phoneCountry: "SY", primaryRegion: "s18" }, { identity });
  let app = response.data.application;
  app = (await call("changeAssessmentStage", { version: app.version, stageId: "company", action: "start" }, { identity })).data.application;
  app = (await call("saveAssessment", { version: app.version, answers: { q01: ["b"] } }, { identity })).data.application;
  const stages = app.stages;
  stages.company.deadlineAt = new Date(Date.now() - 1000).toISOString();
  database.prepare("UPDATE assessments SET stages_json = ? WHERE owner_id = ?").run(JSON.stringify(stages), identity);
  assert.equal((await call("saveAssessment", { version: app.version, answers: { q02: ["c"] } }, { identity })).data.code, "STAGE_EXPIRED");
  app = (await call("getAssessment", undefined, { identity })).data.application;
  assert.equal(app.stages.company.expired, true);
  assert.equal(app.stages.company.completedAt, stages.company.deadlineAt);
  assert.deepEqual(app.answers, { q01: ["b"] });
  const repeated = await call("changeAssessmentStage", { version: 1, stageId: "company", action: "start" }, { identity });
  assert.equal(repeated.data.application.stages.company.deadlineAt, stages.company.deadlineAt);
  response = await call("changeAssessmentStage", { version: app.version, stageId: "profile", action: "start" }, { identity });
  assert.equal(response.status, 200);
  const latest = response.data.application;
  const before = latest.version;
  const saves = await Promise.all([
    call("saveAssessment", { version: before, answers: { q11: ["b"] } }, { identity }),
    call("saveAssessment", { version: before, answers: { q11: ["c"] } }, { identity }),
  ]);
  assert.deepEqual(saves.map(item => item.status).sort(), [200, 409]);
});
