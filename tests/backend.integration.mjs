import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const base = new URL(process.argv[2] || "http://127.0.0.1:4173");
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) throw new Error("Integration tests are allowed only against a local development preview.");
const owner = "qa-" + randomUUID();
const otherOwner = "qa-other-" + randomUUID();
let passed = 0;

async function request(path, { method = "GET", data, identity = owner, origin = base.origin, key } = {}) {
  const headers = { "oai-authenticated-user-id": identity, "oai-authenticated-user-email": `${identity}@example.com` };
  if (data !== undefined) { headers["Content-Type"] = "application/json"; headers.Origin = origin; }
  if (key) headers["Idempotency-Key"] = key;
  const response = await fetch(new URL(path, base), { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await response.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: response.status, json, text, headers: response.headers };
}
function check(name, fn) { fn(); passed++; console.log(`PASS ${name}`); }
const application = { fullName: "مرشح اختبار آلي", city: "مدينة الاختبار", phone: "+966500000000", experience: 2, availability: "متاح فورًا", summary: "اختبار حفظ البيانات", answers: { q04: "أسأل عن المشكلة والمستخدمين والنطاق." }, consent: true };
const scores = { discovery: 5, communication: 5, negotiation: 5, organization: 5, integrity: 4 };
let id;
try {
  const health = await request("/api/health");
  check("D1 health", () => assert.equal(health.json?.database, "connected"));
  const empty = await request("/api/workspace");
  check("new isolated workspace is read-only and empty", () => { assert.equal(empty.status, 200); assert.equal(empty.json?.initialized, false); assert.equal(empty.json?.candidates.length, 0); });
  const forbidden = await request("/api/candidates", { method: "POST", data: application, origin: "https://untrusted.example" });
  check("cross-origin mutation rejected", () => assert.equal(forbidden.status, 403));
  const invalid = await request("/api/candidates", { method: "POST", data: { ...application, consent: false } });
  check("consent is validated", () => assert.equal(invalid.status, 422));
  const key = randomUUID();
  const created = await request("/api/candidates", { method: "POST", data: application, key });
  check("real candidate saved without synthetic rating", () => { assert.equal(created.status, 201, created.text); assert.equal(created.json.candidate.score, null); assert.equal(created.json.candidate.isDemo, false); });
  let candidate = created.json.candidate; id = candidate.id;
  const repeated = await request("/api/candidates", { method: "POST", data: application, key });
  check("duplicate network retry is idempotent", () => assert.equal(repeated.json?.candidate.id, id));
  const alteredRetry = await request("/api/candidates", { method: "POST", data: { ...application, fullName: "بيانات مختلفة للاختبار" }, key });
  check("changed idempotent request rejected", () => assert.equal(alteredRetry.status, 409));
  const reloaded = await request(`/api/candidates/${id}`);
  check("fresh request reads durable answers", () => assert.equal(reloaded.json?.candidate.answers.q04, application.answers.q04));
  const corrected = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, city: "مدينة مصححة", experience: 0, email: "", skills: [] } });
  candidate = corrected.json.candidate;
  check("profile correction preserves unrelated persisted data", () => { assert.equal(candidate.city, "مدينة مصححة"); assert.equal(candidate.experience, 0); assert.equal(candidate.fullName, application.fullName); assert.equal(candidate.answers.q04, application.answers.q04); });
  const foreignRead = await request(`/api/candidates/${id}`, { identity: otherOwner });
  const foreignWrite = await request(`/api/candidates/${id}`, { identity: otherOwner, method: "PATCH", data: { version: 1, note: "غير مصرح" } });
  check("cross-owner read and write denied", () => { assert.equal(foreignRead.status, 404); assert.equal(foreignWrite.status, 404); });
  const partial = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, scores: { discovery: 5 }, note: "أُضيف دليل أولي على فهم احتياج العميل." } });
  candidate = partial.json.candidate;
  check("partial assessment remains incomplete", () => assert.equal(candidate.score, null));
  const incompleteHire = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, status: "hired", note: "سبب قرار تجريبي لاختبار التحقق." } });
  check("selection needs completed assessment", () => { assert.equal(incompleteHire.status, 422); assert.equal(incompleteHire.json?.code, "ASSESSMENT_INCOMPLETE"); });
  const stale = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: 1, note: "ملاحظة من نسخة قديمة لا يجب حفظها." } });
  check("stale update rejected", () => assert.equal(stale.status, 409));
  const complete = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, scores, status: "review" } });
  candidate = complete.json.candidate;
  check("complete score computed on server", () => assert.equal(candidate.score, 96));
  const unjustified = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, status: "hired" } });
  check("final human decision requires a reason", () => assert.equal(unjustified.json?.code, "DECISION_NOTE_REQUIRED"));
  const noAppointment = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, status: "interview" } });
  check("interview status needs appointment", () => assert.equal(noAppointment.json?.code, "INTERVIEW_DETAILS_REQUIRED"));
  const scheduled = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, status: "interview", interviewAt: new Date(Date.now() + 86400000).toISOString(), interviewType: "مقابلة فيديو", interviewNotes: "جدول داخلي فقط" } });
  candidate = scheduled.json.candidate;
  check("interview persisted", () => { assert.equal(candidate.status, "interview"); assert.equal(candidate.interviewType, "مقابلة فيديو"); });
  const cleared = await request(`/api/candidates/${id}`, { method: "PATCH", data: { version: candidate.version, scores: {}, status: "review", interviewAt: null, interviewType: null, interviewNotes: null } });
  candidate = cleared.json.candidate;
  check("explicit clearing removes scores and appointment", () => { assert.equal(candidate.score, null); assert.deepEqual(candidate.scores, {}); assert.equal(candidate.interviewAt, null); });
  const seeded = await request("/api/demo", { method: "POST", data: { action: "seed" } });
  check("six clearly marked demo candidates saved", () => assert.equal(seeded.json?.candidates.filter(c => c.isDemo).length, 6));
  const seedAgain = await request("/api/demo", { method: "POST", data: { action: "seed" } });
  check("demo seed idempotent", () => assert.equal(seedAgain.json?.candidates.length, 7));
  const reset = await request("/api/demo", { method: "POST", data: { action: "reset" } });
  check("demo reset preserves real data", () => { assert.equal(reset.json?.candidates.length, 7); assert.equal(reset.json?.candidates.find(c => c.id === id)?.fullName, application.fullName); });
  const csv = await request("/api/export");
  check("CSV contains real data and excludes demo records", () => { assert.equal(csv.status, 200); assert.match(csv.headers.get("content-type"), /text\/csv/); assert.ok(csv.text.includes(application.fullName)); assert.ok(!csv.text.includes("أحمد العتيبي")); });
  const demoCsv = await request("/api/export?demo=true");
  check("demo export separate", () => { assert.ok(demoCsv.text.includes("أحمد العتيبي")); assert.ok(!demoCsv.text.includes(application.fullName)); });
  const deleted = await request(`/api/candidates/${id}`, { method: "DELETE", data: { version: candidate.version } });
  check("candidate removal committed", () => assert.equal(deleted.json?.deleted, true));
  const deletedRetry = await request("/api/candidates", { method: "POST", data: application, key });
  check("deleted idempotent request cannot resurrect a candidate", () => assert.equal(deletedRetry.status, 410));
  console.log(`${passed} integration assertions passed.`);
} finally {
  const remaining = await request("/api/workspace");
  for (const candidate of remaining.json?.candidates ?? []) await request(`/api/candidates/${candidate.id}`, { method: "DELETE", data: { version: candidate.version } });
}
