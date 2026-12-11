import { z } from "zod";
import { getChatGPTUser } from "@/app/chatgpt-auth";
import { ApiError, actor, body, endpoint, json, storage } from "./server";
import { dispatchAssessmentNotification, enqueueAssessmentNotification } from "./assessment-notifications";
import { runRequestBackgroundTask } from "./request-execution-context";
import { normalizePhone, phoneCountryHint } from "./phone";
import {
  AssessmentInputError, assessmentContentVersion, assessmentQuestions, assessmentStageIds,
  assessmentStages, calculateAssessmentScore, mergeAssessmentAnswers, newAssessmentStages,
  validateCompleteStage, weeklyAvailabilityHours, type AssessmentAnswerKey,
} from "./assessment-domain";
// This file is imported only by API route modules. Never import this private
// answer key from a client component or public assessment content module.
import answerKey from "./assessment-private/answer-key.json";
import type { AssessmentAnswer, AssessmentAnswers, AssessmentApplication, AssessmentResponse, AssessmentStageId, AssessmentStageState } from "./assessment-types";

export type AssessmentRow = {
  id: string; owner_id: string; full_name: string; email: string; status: "draft" | "submitted";
  phone_e164: string | null; phone_country: string | null;
  answers_json: string; stages_json: string; primary_region: string; alternative_regions_json: string;
  grade_json: string | null; confirmation: string | null; submitted_at: string | null;
  consent_at: string; content_version: string; created_at: string; updated_at: string; version: number;
};
type AssessmentUser = { id: string; name: string; email: string };
const optionId = z.string().min(1).max(40);
const optionArray = z.array(optionId).max(12);
const answersSchema = z.record(z.string(), z.union([optionArray, z.record(z.string(), optionArray)])).refine(value => Object.keys(value).length <= 60, "توجد إجابات أكثر من المسموح.");
const versionSchema = z.number().int().min(1);
const regionSchema = z.string().regex(/^s(?:0[1-9]|1[0-8])$/, "اختر قطاعًا من قطاعات حلب المعروضة.");
const alternativeSchema = z.array(regionSchema).max(2, "يمكن اختيار منطقتين بديلتين كحد أقصى.");
const phoneSchema = z.string({ error: issue => issue.input === undefined ? "أدخل رقم هاتف للتواصل معك." : undefined }).trim().min(1, "أدخل رقم هاتف للتواصل معك.").max(80, "رقم الهاتف طويل جدًا.");
const phoneCountrySchema = z.string({ error: issue => issue.input === undefined ? "اختر دولة رقم الهاتف." : undefined }).length(2, "اختر دولة رقم الهاتف.");
const emailSchema = z.string().trim().max(254, "البريد الإلكتروني طويل جدًا.").pipe(z.union([z.literal(""), z.string().email("أدخل بريدًا إلكترونيًا صالحًا أو اتركه فارغًا.")]));
const createSchema = z.object({
  consent: z.literal(true), primaryRegion: regionSchema, alternativeRegions: alternativeSchema.default([]),
  phone: phoneSchema, phoneCountry: phoneCountrySchema, email: emailSchema.default(""),
}).strict();
const saveSchema = z.object({
  version: versionSchema, answers: answersSchema.optional(), primaryRegion: regionSchema.optional(), alternativeRegions: alternativeSchema.optional(),
  phone: phoneSchema.optional(), phoneCountry: phoneCountrySchema.optional(), email: emailSchema.optional(),
}).strict().refine(input => (input.phone === undefined) === (input.phoneCountry === undefined), {
  message: "أرسل رقم الهاتف مع دولته لتحديث بيانات التواصل.", path: ["phone"],
});
const stageSchema = z.object({ version: versionSchema, stageId: z.enum(["company", "profile", "field", "schedule", "final"]), action: z.enum(["start", "complete"]) }).strict();
const submitSchema = z.object({ version: versionSchema, confirmed: z.literal(true) }).strict();

async function userIdentity(): Promise<AssessmentUser> {
  const [identity, user] = await Promise.all([actor(), getChatGPTUser()]);
  return { ...identity, email: user?.email ?? "" };
}

function checkRegions(primary: string, alternatives: string[]): void {
  if (new Set(alternatives).size !== alternatives.length || alternatives.includes(primary)) throw new ApiError(422, "اختر مناطق مختلفة للمنطقة الأساسية والمنطقتين البديلتين.", "DUPLICATE_REGION");
}

function requiredPhone(phone: string | null, country: string | null) {
  if (!phone || !country) throw new ApiError(422, "أضف رقم هاتف للتواصل معك قبل إرسال الطلب.", "PHONE_REQUIRED");
  const normalized = normalizePhone(phone, country);
  if (!normalized) throw new ApiError(422, "راجع رقم الهاتف واختر الدولة المطابقة لمفتاحه.", "INVALID_PHONE");
  return normalized;
}

export function assessmentFromRow(row: AssessmentRow): AssessmentApplication {
  const answers: AssessmentAnswers = JSON.parse(row.answers_json);
  return {
    id: row.id, version: row.version, status: row.status, fullName: row.full_name, email: row.email,
    phone: row.phone_e164 ?? null, phoneCountry: row.phone_country ?? null,
    answers, primaryRegion: row.primary_region, alternativeRegions: JSON.parse(row.alternative_regions_json),
    stages: JSON.parse(row.stages_json), confirmation: row.confirmation, submittedAt: row.submitted_at,
    score: row.status === "submitted" && row.grade_json ? JSON.parse(row.grade_json) : null,
    weeklyHours: weeklyAvailabilityHours(answers), createdAt: row.created_at, updatedAt: row.updated_at,
    consentAt: row.consent_at, contentVersion: row.content_version,
  };
}

function result(user: AssessmentUser, row: AssessmentRow | null, status = 200, countryHint?: AssessmentResponse["countryHint"]) {
  const data: AssessmentResponse = { application: row ? assessmentFromRow(row) : null, user: { name: user.name, email: user.email }, ...(countryHint ? { countryHint } : {}), serverTime: new Date().toISOString() };
  return json(data, status);
}

async function readRow(ownerId: string): Promise<AssessmentRow | null> {
  return storage().prepare("SELECT * FROM assessments WHERE owner_id = ?").bind(ownerId).first<AssessmentRow>();
}

async function requireRow(ownerId: string): Promise<AssessmentRow> {
  const row = await readRow(ownerId);
  if (!row) throw new ApiError(404, "ابدأ طلب التقديم أولًا.", "ASSESSMENT_NOT_FOUND");
  return row;
}

function requireDraft(row: AssessmentRow, version: number): void {
  if (row.status !== "draft") throw new ApiError(409, "أُرسل هذا الطلب للمراجعة ولا يمكن تعديل إجاباته.", "ASSESSMENT_SUBMITTED");
  if (row.content_version !== assessmentContentVersion) throw new ApiError(409, "إصدار هذا الطلب مختلف عن النموذج الحالي. تواصل مع الإدارة لمراجعته دون فقد بياناتك.", "ASSESSMENT_VERSION_CHANGED");
  if (row.version !== version) throw new ApiError(409, "حُفظت نسخة أحدث من الطلب. حدّث البيانات ثم أعد المحاولة.", "VERSION_CONFLICT");
}

async function commit(row: AssessmentRow, patch: Partial<AssessmentRow>, enqueueEmail = false): Promise<AssessmentRow> {
  const next = { ...row, ...patch, updated_at: new Date().toISOString(), version: row.version + 1 };
  const db = storage();
  const update = db.prepare(`UPDATE assessments SET
    answers_json = ?, stages_json = ?, primary_region = ?, alternative_regions_json = ?, grade_json = ?,
    confirmation = ?, submitted_at = ?, status = ?, email = ?, phone_e164 = ?, phone_country = ?, updated_at = ?, version = version + 1
    WHERE owner_id = ? AND id = ? AND version = ? AND status = 'draft'`).bind(
      next.answers_json, next.stages_json, next.primary_region, next.alternative_regions_json, next.grade_json,
      next.confirmation, next.submitted_at, next.status, next.email, next.phone_e164 ?? null, next.phone_country ?? null,
      next.updated_at, row.owner_id, row.id, row.version,
    );
  const changed = enqueueEmail
    ? (await db.batch([update, enqueueAssessmentNotification(db, {
      id: next.id, ownerId: next.owner_id, version: next.version, fullName: next.full_name,
      confirmation: next.confirmation!, submittedAt: next.submitted_at!,
    })]))[0]
    : await update.run();
  if (changed.meta.changes !== 1) throw new ApiError(409, "حُفظت نسخة أحدث من الطلب. أعد تحميل البيانات قبل المتابعة.", "VERSION_CONFLICT");
  return next;
}

async function attemptSubmissionNotification(assessmentId: string): Promise<void> {
  // Once the application is committed, a mail outage must never change its
  // saved receipt or delay that receipt while the provider responds. Workers
  // keeps this one bounded attempt alive after the response; the event remains
  // durable if execution is interrupted. Other runtimes use an awaited fallback.
  await runRequestBackgroundTask(async () => {
    try { await dispatchAssessmentNotification(assessmentId); }
    catch { console.error("Assessment notification attempt failed; durable state retained for admin review."); }
  });
}

async function expireTimedStages(ownerId: string): Promise<AssessmentRow | null> {
  // Clock and completion timestamps live on the server. A reload, a new tab or
  // changing the browser clock never starts a fresh timed attempt.
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await readRow(ownerId);
    if (!row || row.status !== "draft") return row;
    const stages: Record<AssessmentStageId, AssessmentStageState> = JSON.parse(row.stages_json);
    let expired = false;
    for (const id of ["company", "field"] as const) {
      const state = stages[id];
      if (state.startedAt && state.deadlineAt && !state.completedAt && Date.now() >= Date.parse(state.deadlineAt)) {
        stages[id] = { ...state, completedAt: state.deadlineAt, expired: true };
        expired = true;
      }
    }
    if (!expired) return row;
    try { return await commit(row, { stages_json: JSON.stringify(stages) }); }
    catch (error) { if (!(error instanceof ApiError) || error.code !== "VERSION_CONFLICT" || attempt === 2) throw error; }
  }
  return readRow(ownerId);
}

function canonicalAnswer(answer: AssessmentAnswer | undefined): string {
  if (answer === undefined) return "undefined";
  if (Array.isArray(answer)) return JSON.stringify([...answer].sort());
  return JSON.stringify(Object.fromEntries(Object.entries(answer).sort(([a], [b]) => a.localeCompare(b)).map(([day, slots]) => [day, [...slots].sort()])));
}

function assessmentEndpoint(work: () => Promise<Response>): Promise<Response> {
  return endpoint(async () => {
    try { return await work(); }
    catch (error) {
      if (error instanceof AssessmentInputError) throw new ApiError(422, error.message, error.code);
      throw error;
    }
  });
}

export function getAssessment(request?: Request): Promise<Response> {
  return assessmentEndpoint(async () => {
    const user = await userIdentity();
    // Only edge-provided metadata supplies this convenience default. No
    // third-party location lookup, precise location permission, or IP storage.
    const country = (request as (Request & { cf?: { country?: unknown } }) | undefined)?.cf?.country;
    return result(user, await expireTimedStages(user.id), 200, phoneCountryHint(country));
  });
}

export function createAssessment(request: Request): Promise<Response> {
  return assessmentEndpoint(async () => {
    const user = await userIdentity();
    const input = await body(request, createSchema);
    checkRegions(input.primaryRegion, input.alternativeRegions);
    const contact = requiredPhone(input.phone, input.phoneCountry);
    const existing = await expireTimedStages(user.id);
    if (existing) return result(user, existing);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    await storage().prepare(`INSERT INTO assessments
      (id, owner_id, full_name, email, phone_e164, phone_country, status, answers_json, stages_json, primary_region, alternative_regions_json,
       grade_json, confirmation, submitted_at, consent_at, content_version, created_at, updated_at, version)
      VALUES (?, ?, ?, ?, ?, ?, 'draft', '{}', ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, 1)
      ON CONFLICT(owner_id) DO NOTHING`).bind(id, user.id, user.name, input.email, contact.phone, contact.country,
        JSON.stringify(newAssessmentStages()), input.primaryRegion, JSON.stringify(input.alternativeRegions), now, assessmentContentVersion, now, now).run();
    const saved = await requireRow(user.id);
    return result(user, saved, saved.id === id ? 201 : 200);
  });
}

export function saveAssessment(request: Request): Promise<Response> {
  return assessmentEndpoint(async () => {
    const user = await userIdentity();
    const input = await body(request, saveSchema);
    const row = await requireRow(user.id);
    requireDraft(row, input.version);
    const contact = input.phone !== undefined ? requiredPhone(input.phone, input.phoneCountry ?? null) : null;
    const answers: AssessmentAnswers = JSON.parse(row.answers_json);
    const stages: Record<AssessmentStageId, AssessmentStageState> = JSON.parse(row.stages_json);
    for (const [id, value] of Object.entries(input.answers ?? {})) {
      const question = assessmentQuestions.find(item => item.id === id);
      if (!question) throw new ApiError(422, "توجد أسئلة غير معروفة.", "UNKNOWN_QUESTION");
      if (canonicalAnswer(answers[id]) === canonicalAnswer(value)) continue;
      const state = stages[question.stage as AssessmentStageId];
      if (!state.startedAt) throw new ApiError(422, "ابدأ المرحلة قبل حفظ إجابتها.", "STAGE_NOT_STARTED");
      const timed = question.stage === "company" || question.stage === "field";
      if (timed && state.completedAt) throw new ApiError(409, "أُغلقت هذه المرحلة ولا يمكن تغيير إجاباتها.", "STAGE_LOCKED");
      if (timed && state.deadlineAt && Date.now() >= Date.parse(state.deadlineAt)) throw new ApiError(409, "انتهى وقت المرحلة. ستُعتمد الإجابات التي حفظها الخادم قبل انتهاء الوقت.", "STAGE_EXPIRED");
    }
    const merged = mergeAssessmentAnswers(answers, (input.answers ?? {}) as AssessmentAnswers);
    const primary = input.primaryRegion ?? row.primary_region;
    const alternatives = input.alternativeRegions ?? JSON.parse(row.alternative_regions_json) as string[];
    checkRegions(primary, alternatives);
    const saved = await commit(row, {
      answers_json: JSON.stringify(merged), primary_region: primary, alternative_regions_json: JSON.stringify(alternatives),
      ...(contact ? { phone_e164: contact.phone, phone_country: contact.country } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
    });
    return result(user, saved);
  });
}

export function changeAssessmentStage(request: Request): Promise<Response> {
  return assessmentEndpoint(async () => {
    const user = await userIdentity();
    const input = await body(request, stageSchema);
    const row = await requireRow(user.id);
    const stages: Record<AssessmentStageId, AssessmentStageState> = JSON.parse(row.stages_json);
    const stage = stages[input.stageId];
    // Retrying an already accepted transition cannot start the timer again.
    if (row.status === "draft" && ((input.action === "start" && stage.startedAt) || (input.action === "complete" && stage.completedAt))) return result(user, row);
    requireDraft(row, input.version);
    const now = new Date().toISOString();
    const config = assessmentStages.find(item => item.id === input.stageId)!;
    if (input.action === "start") {
      const previous = assessmentStageIds.slice(0, assessmentStageIds.indexOf(input.stageId));
      if (previous.some(id => !stages[id].completedAt)) throw new ApiError(422, "أكمل المرحلة السابقة قبل بدء المرحلة التالية.", "PREVIOUS_STAGE_INCOMPLETE");
      stages[input.stageId] = { startedAt: now, deadlineAt: config.timeLimitSeconds ? new Date(Date.parse(now) + config.timeLimitSeconds * 1000).toISOString() : null, completedAt: null, expired: false };
    } else {
      if (!stage.startedAt) throw new ApiError(422, "ابدأ المرحلة أولًا.", "STAGE_NOT_STARTED");
      const expired = !!stage.deadlineAt && Date.now() >= Date.parse(stage.deadlineAt);
      if (!expired) validateCompleteStage(input.stageId, JSON.parse(row.answers_json));
      stages[input.stageId] = { ...stage, completedAt: expired ? stage.deadlineAt : now, expired };
    }
    return result(user, await commit(row, { stages_json: JSON.stringify(stages) }));
  });
}

export function submitAssessment(request: Request): Promise<Response> {
  return assessmentEndpoint(async () => {
    const user = await userIdentity();
    const input = await body(request, submitSchema);
    const row = await requireRow(user.id);
    // The saved receipt is authoritative, including after a connection drops
    // between committing the submission and receiving its HTTP response.
    if (row.status === "submitted") {
      await attemptSubmissionNotification(row.id);
      return result(user, row);
    }
    requireDraft(row, input.version);
    requiredPhone(row.phone_e164, row.phone_country);
    const answers: AssessmentAnswers = JSON.parse(row.answers_json);
    const stages: Record<AssessmentStageId, AssessmentStageState> = JSON.parse(row.stages_json);
    if (["company", "profile", "field", "schedule"].some(id => !stages[id as AssessmentStageId].completedAt) || !stages.final.startedAt) throw new ApiError(422, "أكمل مراحل الطلب قبل الإرسال.", "ASSESSMENT_INCOMPLETE");
    for (const stageId of ["profile", "schedule", "final"] as const) validateCompleteStage(stageId, answers);
    if (!Array.isArray(answers.q60) || answers.q60.length !== 1 || answers.q60[0] !== "a") throw new ApiError(422, "اختر تأكيد إرسال الطلب بعد اكتمال المراجعة.", "SUBMISSION_CONFIRMATION_REQUIRED");
    const now = new Date().toISOString();
    stages.final = { ...stages.final, completedAt: stages.final.completedAt ?? now, expired: false };
    const score = calculateAssessmentScore(answers, answerKey as AssessmentAnswerKey);
    const confirmation = `ELV-${now.slice(0, 10).replaceAll("-", "")}-${row.id.replaceAll("-", "").slice(0, 12).toUpperCase()}`;
    try {
      const saved = await commit(row, { status: "submitted", stages_json: JSON.stringify(stages), grade_json: JSON.stringify(score), confirmation, submitted_at: now }, true);
      await attemptSubmissionNotification(saved.id);
      return result(user, saved);
    } catch (error) {
      if (error instanceof ApiError && error.code === "VERSION_CONFLICT") {
        const saved = await requireRow(user.id);
        if (saved.status === "submitted") {
          await attemptSubmissionNotification(saved.id);
          return result(user, saved);
        }
      }
      throw error;
    }
  });
}
