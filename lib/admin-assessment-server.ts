import { env } from "cloudflare:workers";
import { ApiError, actor, endpoint, json, storage, type Actor } from "./server";
import { assessmentFromRow, type AssessmentRow } from "./assessment-server";
import { normalizePhoneDigits } from "./phone";
import {
  assessmentContentVersion, assessmentQuestions, selectedOptions,
  type AssessmentAnswerKey, type AssessmentQuestion,
} from "./assessment-domain";
// This module is imported by admin API routes only. Never import it from a
// client component: correct answers are returned only after server-side auth.
import answerKey from "./assessment-private/answer-key.json";
import type { AssessmentAnswers, AssessmentStageId } from "./assessment-types";
import type {
  AdminAssessmentAccess, AdminAssessmentDetailResponse, AdminAssessmentListResponse,
  AdminAssessmentQuestion, AdminAssessmentSummary,
} from "./admin-assessment-types";

function mayReview(user: Actor): boolean {
  const configured = typeof env.RECRUITMENT_ADMIN_USER_IDS === "string"
    ? env.RECRUITMENT_ADMIN_USER_IDS.split(",").map(id => id.trim()).filter(Boolean)
    : [];
  if (configured.length) return configured.includes(user.id);
  // Explicitly limited to the existing local development identity. Production
  // fails closed until the owner configures exact site-scoped reviewer IDs.
  return process.env.NODE_ENV === "development" && user.id === "local-reviewer";
}

export async function requireReviewer(): Promise<Actor> {
  const user = await actor();
  if (!mayReview(user)) throw new ApiError(403, "هذه الصفحة متاحة لمسؤولي مراجعة الطلبات فقط.", "ADMIN_REQUIRED");
  return user;
}

export function getAdminAssessmentAccess(): Promise<Response> {
  return endpoint(async () => {
    const user = await actor();
    const canReview = mayReview(user);
    const data: AdminAssessmentAccess = {
      canReview, reviewer: canReview ? { name: user.name } : null,
      serverTime: new Date().toISOString(),
    };
    return json(data);
  });
}

function integerParameter(value: string | null, fallback: number, maximum: number): number {
  if (value === null) return fallback;
  if (!/^[1-9]\d*$/.test(value)) throw new ApiError(422, "رقم الصفحة أو عدد الطلبات في الصفحة غير صالح.", "INVALID_PAGINATION");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed > maximum) throw new ApiError(422, "رقم الصفحة أو عدد الطلبات في الصفحة خارج الحد المسموح.", "INVALID_PAGINATION");
  return parsed;
}

function queryFilters(request: Request) {
  const parameters = new URL(request.url).searchParams;
  const page = integerParameter(parameters.get("page"), 1, 1_000_000);
  const pageSize = integerParameter(parameters.get("pageSize"), 20, 50);
  const query = (parameters.get("q") ?? "").trim();
  if (query.length > 160) throw new ApiError(422, "نص البحث طويل جدًا. استخدم اسمًا أو رقم هاتف أو بريدًا أو رقم طلب.", "INVALID_SEARCH");
  const region = parameters.get("region") ?? "";
  if (region && !/^s(?:0[1-9]|1[0-8])$/.test(region)) throw new ApiError(422, "اختر قطاعًا من قطاعات حلب المعروضة.", "INVALID_REGION");
  const minScore = parameters.get("minScore");
  if (minScore !== null && (!/^\d{1,3}(?:\.\d{1,2})?$/.test(minScore) || Number(minScore) > 100)) {
    throw new ApiError(422, "الحد الأدنى للنتيجة يجب أن يكون رقمًا من ٠ إلى ١٠٠.", "INVALID_SCORE_FILTER");
  }

  const conditions = ["status = 'submitted'"];
  const values: (string | number)[] = [];
  if (query) {
    // Treat percent, underscore and backslash as literal search characters.
    const like = `%${query.replace(/[\\%_]/g, character => `\\${character}`)}%`;
    const fields = ["full_name LIKE ? ESCAPE '\\' COLLATE NOCASE", "email LIKE ? ESCAPE '\\' COLLATE NOCASE", "confirmation LIKE ? ESCAPE '\\' COLLATE NOCASE"];
    values.push(like, like, like);
    // Stored contact numbers use E.164. Accept local/international formatting
    // in a numeric search, while retaining literal text search for other fields.
    const normalized = normalizePhoneDigits(query).replace(/[\s().\-\u061c\u200e\u200f]/g, "");
    if (/^\+?\d+$/.test(normalized)) {
      const digits = normalized.replace(/^\+|^00|^0/, "");
      if (digits) { fields.push("phone_e164 LIKE ?"); values.push(`%${digits}%`); }
    }
    conditions.push(`(${fields.join(" OR ")})`);
  }
  if (region) { conditions.push("primary_region = ?"); values.push(region); }
  if (minScore !== null) {
    conditions.push("CAST(json_extract(grade_json, '$.total') AS REAL) >= ?");
    values.push(Number(minScore));
  }
  return { page, pageSize, where: conditions.join(" AND "), values };
}

function optionLabels(question: AssessmentQuestion, answers: AssessmentAnswers): string[] {
  const answer = answers[question.id];
  if (!answer) return [];
  if (question.type === "availability" && !Array.isArray(answer)) {
    const daysQuestion = assessmentQuestions.find(item => item.id === question.daysSource);
    return (daysQuestion?.options ?? []).flatMap(day => {
      const slots = answer[day.id];
      if (!slots?.length) return [];
      const labels = slots.map(id => question.options.find(option => option.id === id)?.label ?? id);
      return [`${day.label}: ${labels.join("، ")}`];
    });
  }
  if (!Array.isArray(answer)) return [];
  const options = selectedOptions(question, answers);
  return answer.map(id => options.find(option => option.id === id)?.label ?? id);
}

function answerLabel(id: string, answers: AssessmentAnswers): string | null {
  const question = assessmentQuestions.find(item => item.id === id);
  return question ? optionLabels(question, answers).join("، ") || null : null;
}

function summary(row: AssessmentRow): AdminAssessmentSummary {
  const application = assessmentFromRow(row);
  const sameVersion = row.content_version === assessmentContentVersion;
  return {
    id: application.id, fullName: application.fullName, email: application.email,
    phone: application.phone, phoneCountry: application.phoneCountry,
    confirmation: application.confirmation, submittedAt: application.submittedAt,
    primaryRegion: application.primaryRegion, alternativeRegions: application.alternativeRegions,
    score: application.score, weeklyHours: application.weeklyHours,
    workModeLabel: sameVersion ? answerLabel("q45", application.answers) : null,
    salaryLabel: sameVersion ? answerLabel("q57", application.answers) : null,
    startLabel: sameVersion ? answerLabel("q55", application.answers) : null,
  };
}

export function listAdminAssessments(request: Request): Promise<Response> {
  return endpoint(async () => {
    await requireReviewer();
    const { page, pageSize, where, values } = queryFilters(request);
    const database = storage();
    const [count, rows] = await Promise.all([
      database.prepare(`SELECT COUNT(*) AS total FROM assessments WHERE ${where}`).bind(...values).first<{ total: number }>(),
      database.prepare(`SELECT * FROM assessments WHERE ${where} ORDER BY submitted_at DESC, id DESC LIMIT ? OFFSET ?`)
        .bind(...values, pageSize, (page - 1) * pageSize).all<AssessmentRow>(),
    ]);
    const total = count?.total ?? 0;
    const data: AdminAssessmentListResponse = {
      assessments: rows.results.map(summary),
      pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      serverTime: new Date().toISOString(),
    };
    return json(data);
  });
}

function decodedQuestion(question: AssessmentQuestion, answers: AssessmentAnswers): AdminAssessmentQuestion {
  const answer = answers[question.id];
  const selectedOptionIds = Array.isArray(answer) ? answer : [];
  const options = selectedOptions(question, answers);
  const expected = (answerKey as AssessmentAnswerKey).answers.find(item => item.questionId === question.id);
  const isCorrect = Boolean(expected && Array.isArray(answer) && answer.length === expected.correct.length
    && new Set(answer).size === answer.length && expected.correct.every(id => answer.includes(id)));
  return {
    id: question.id, stage: question.stage as AssessmentStageId, type: question.type, title: question.title,
    selectedOptionIds, selectedLabels: optionLabels(question, answers),
    options: options.map(option => ({ id: option.id, label: option.label, selected: selectedOptionIds.includes(option.id) })),
    grading: expected ? {
      isCorrect, correctOptionIds: [...expected.correct],
      correctLabels: expected.correct.map(id => options.find(option => option.id === id)?.label ?? id),
      rawPoints: expected.rawPoints, earnedPoints: isCorrect ? expected.rawPoints : 0,
    } : null,
  };
}

export function getAdminAssessment(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  return endpoint(async () => {
    // Authorize before parsing an ID or issuing any record lookup, including
    // requests for another applicant or a draft guessed by its UUID.
    await requireReviewer();
    const { id } = await context.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      throw new ApiError(422, "رقم ملف الطلب غير صالح.", "INVALID_ASSESSMENT_ID");
    }
    const row = await storage().prepare("SELECT * FROM assessments WHERE id = ? AND status = 'submitted'").bind(id).first<AssessmentRow>();
    if (!row) throw new ApiError(404, "الطلب المرسل غير موجود.", "ASSESSMENT_NOT_FOUND");
    const application = assessmentFromRow(row);
    const contentMatchesCurrent = row.content_version === assessmentContentVersion;
    const data: AdminAssessmentDetailResponse = {
      application,
      // Do not relabel or regrade an old version with today's question text.
      // Its saved score and raw answers remain available for manual review.
      questions: contentMatchesCurrent ? assessmentQuestions.map(question => decodedQuestion(question, application.answers)) : [],
      contentMatchesCurrent, serverTime: new Date().toISOString(),
    };
    return json(data);
  });
}
