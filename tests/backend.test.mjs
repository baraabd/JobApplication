import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";

// Compile the two dependency-free domain modules in memory so the test suite
// needs no additional runner, build artifacts, or browser/runtime mocks.
const require = createRequire(import.meta.url);
const toModule = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const transpile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const domainUrl = toModule(transpile(await readFile(new URL("../lib/domain.ts", import.meta.url), "utf8")));
const domain = await import(domainUrl);
const validationSource = transpile(await readFile(new URL("../lib/validation.ts", import.meta.url), "utf8"))
  .replace('from "./domain"', `from "${domainUrl}"`)
  .replace('from "zod"', `from "${pathToFileURL(require.resolve("zod")).href}"`);
const validation = await import(toModule(validationSource));
const all = score => Object.fromEntries(domain.CRITERION_IDS.map(id => [id, score]));

test("complete ratings have a transparent weighted score", () => {
  assert.equal(domain.calculateScore(all(5)), 100);
  assert.equal(domain.calculateScore(all(3)), 60);
  assert.equal(domain.calculateScore(all(1)), 20);
  assert.equal(domain.calculateScore({ ...all(5), integrity: 4 }), 96);
  const weighted = domain.DEFAULT_CRITERIA.map((criterion, index) => ({ ...criterion, weight: index ? 15 : 40 }));
  assert.equal(domain.calculateScore({ ...all(5), discovery: 1 }, weighted), 68);
});
test("incomplete, fractional, invalid and nonfinite ratings cannot appear final", () => {
  assert.equal(domain.calculateScore({}), null);
  assert.equal(domain.calculateScore({ discovery: 5 }), null);
  for (const invalid of [0, 6, 4.5, NaN, Infinity, "5"]) assert.equal(domain.calculateScore({ ...all(4), integrity: invalid }), null);
});
test("invalid or duplicate weighting cannot distort totals", () => {
  assert.equal(domain.calculateScore(all(5), domain.DEFAULT_CRITERIA.map(c => ({ ...c, weight: 21 }))), null);
  assert.equal(domain.calculateScore(all(5), [...domain.DEFAULT_CRITERIA.slice(1), domain.DEFAULT_CRITERIA[1]]), null);
  assert.equal(domain.calculateScore(all(4), [...domain.DEFAULT_CRITERIA].reverse()), 80);
});
test("question bank has 15 stable IDs and 3 questions for every competency", () => {
  assert.equal(domain.QUESTIONS.length, 15);
  assert.equal(new Set(domain.QUESTIONS.map(q => q.id)).size, 15);
  for (const id of domain.CRITERION_IDS) assert.equal(domain.QUESTIONS.filter(q => q.criterionId === id).length, 3);
});
const application = { fullName: "متقدم للاختبار", city: "مدينة الاختبار", phone: "+966500000000", experience: 0, availability: "متاح فورًا", consent: true };
test("application validates consent, phone, bounds and rejects extra sensitive fields", () => {
  const parsed = validation.createCandidateSchema.parse(application);
  assert.deepEqual(parsed.answers, {});
  assert.equal(parsed.email, "");
  for (const change of [{ consent: false }, { phone: "invalid" }, { experience: -1 }, { experience: 0.5 }, { gender: "female" }, { age: 35 }, { summary: "a".repeat(6001) }]) {
    assert.equal(validation.createCandidateSchema.safeParse({ ...application, ...change }).success, false);
  }
});
test("assessment input rejects unknown questions, unauthorized fields and invalid ratings", () => {
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, scores: all(4) }).success, true);
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, scores: { gender: 5 } }).success, false);
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, answers: { q99: "unknown" } }).success, false);
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, ownerId: "another-user" }).success, false);
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1 }).success, false);
  assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, interviewAt: "tomorrow" }).success, false);
});
test("basic profile corrections share create validators and do not erase omitted fields", () => {
  const correction = validation.patchCandidateSchema.parse({ version: 3, fullName: "اسم مصحّح", city: "جدة", phone: "+966500000001", email: "", experience: 0, availability: "بعد أسبوعين", education: "", skills: [] });
  assert.equal(correction.experience, 0);
  assert.deepEqual(correction.skills, []);
  assert.equal(correction.email, "");
  const nameOnly = validation.patchCandidateSchema.parse({ version: 1, fullName: "اسم جديد" });
  assert.equal(nameOnly.skills, undefined);
  assert.equal(nameOnly.email, undefined);
  for (const invalid of [{ fullName: "ا" }, { phone: "غير صحيح" }, { email: "not-email" }, { experience: -1 }, { skills: ["a".repeat(61)] }, { isDemo: true }, { id: "other-id" }, { consent: true }]) {
    assert.equal(validation.patchCandidateSchema.safeParse({ version: 1, ...invalid }).success, false);
  }
});
test("criteria require all fixed IDs exactly once and total 100", () => {
  assert.equal(validation.criteriaSchema.safeParse({ criteria: domain.DEFAULT_CRITERIA }).success, true);
  assert.equal(validation.criteriaSchema.safeParse({ criteria: domain.DEFAULT_CRITERIA.map(c => ({ ...c, weight: 19 })) }).success, false);
  assert.equal(validation.criteriaSchema.safeParse({ criteria: [...domain.DEFAULT_CRITERIA.slice(1), domain.DEFAULT_CRITERIA[1]] }).success, false);
});
test("CSV exports escape formula injection, quotes and preserve multiline data", () => {
  assert.equal(domain.csvCell("=HYPERLINK(\"x\")"), '"\'=HYPERLINK(""x"")"');
  assert.equal(domain.csvCell(" \t+123"), '"\' \t+123"');
  assert.equal(domain.csvCell("@SUM(1)"), '"\'@SUM(1)"');
  assert.equal(domain.csvCell('first\n"second"'), '"first\n""second"""');
  assert.equal(domain.csvCell(null), '""');
});
