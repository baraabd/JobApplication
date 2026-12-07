import questionData from "./assessment-data/questions.json";
import type { AssessmentAnswer, AssessmentAnswers, AssessmentScore, AssessmentStageId, AssessmentStageState } from "./assessment-types";

export type AssessmentQuestion = {
  id: string; stage: string; type: string; title: string; required: boolean;
  options: { id: string; label: string; durationMinutes?: number }[];
  minSelections?: number; maxSelections?: number; exclusiveOptionIds?: string[];
  daysSource?: string; minTotalSlots?: number;
  modeFrom?: string; modeMap?: Record<string, string>;
  variants?: Record<string, { options: { id: string; label: string }[] }>;
};
export const assessmentQuestions = questionData.questions as AssessmentQuestion[];
export const assessmentStages = questionData.stages;
export const assessmentStageIds: AssessmentStageId[] = ["company", "profile", "field", "schedule", "final"];
export const assessmentContentVersion = questionData.version;

export class AssessmentInputError extends Error {
  constructor(message: string, public code = "INVALID_ASSESSMENT_ANSWER") { super(message); }
}

export function newAssessmentStages(): Record<AssessmentStageId, AssessmentStageState> {
  return Object.fromEntries(assessmentStageIds.map(id => [id, { startedAt: null, deadlineAt: null, completedAt: null, expired: false }])) as Record<AssessmentStageId, AssessmentStageState>;
}

export function salaryMode(answers: AssessmentAnswers): string | undefined {
  const q = assessmentQuestions.find(question => question.type === "salary")!;
  const source = answers[q.modeFrom!];
  return Array.isArray(source) ? q.modeMap?.[source[0]] : undefined;
}

export function selectedOptions(question: AssessmentQuestion, answers: AssessmentAnswers) {
  if (question.type !== "salary") return question.options;
  return question.variants?.[salaryMode(answers) ?? ""]?.options ?? [];
}

function fail(question: AssessmentQuestion, message: string): never {
  throw new AssessmentInputError(`${question.title} ${message}`);
}

export function validateAnswer(question: AssessmentQuestion, value: AssessmentAnswer | undefined, answers: AssessmentAnswers, requireComplete = false): void {
  if (value === undefined) {
    if (requireComplete && question.required) fail(question, "اختر إجابة للمتابعة.");
    return;
  }
  if (question.type === "availability") {
    if (Array.isArray(value) || value === null || typeof value !== "object") fail(question, "اختر الفترات من الجدول.");
    const selectedDays = answers[question.daysSource!];
    const days = Array.isArray(selectedDays) ? selectedDays : [];
    const slotIds = new Set(question.options.map(option => option.id));
    let count = 0;
    for (const [day, slots] of Object.entries(value)) {
      if (!days.includes(day)) fail(question, "توجد فترة ليوم لم تختره ضمن الأيام المتاحة.");
      if (!Array.isArray(slots) || slots.some(slot => typeof slot !== "string" || !slotIds.has(slot)) || new Set(slots).size !== slots.length) fail(question, "توجد فترة غير صالحة أو مكررة.");
      count += slots.length;
    }
    if (requireComplete && count < (question.minTotalSlots ?? 1)) fail(question, "اختر فترة واحدة على الأقل.");
    return;
  }
  if (!Array.isArray(value)) fail(question, "يجب أن تكون الإجابة من الخيارات المعروضة.");
  const allowed = new Set(selectedOptions(question, answers).map(option => option.id));
  if (value.some(option => typeof option !== "string" || !allowed.has(option))) fail(question, "توجد إجابة غير متاحة لهذا السؤال.");
  if (new Set(value).size !== value.length) fail(question, "لا يمكن تكرار الخيار.");
  const max = question.type === "multi" ? question.maxSelections ?? allowed.size : 1;
  const min = question.type === "multi" ? question.minSelections ?? 1 : 1;
  if (value.length > max) fail(question, `الحد الأقصى ${max} خيارات.`);
  if (requireComplete && question.required && value.length < min) fail(question, min === 1 ? "اختر إجابة للمتابعة." : `اختر ${min} إجابات للمتابعة.`);
  if (value.length > 1 && question.exclusiveOptionIds?.some(option => value.includes(option))) fail(question, "خيار «لا يوجد» أو ما يماثله مستقل ولا يجمع مع خيارات أخرى.");
}

export function validateCompleteStage(stageId: AssessmentStageId, answers: AssessmentAnswers): void {
  for (const question of assessmentQuestions.filter(question => question.stage === stageId)) validateAnswer(question, answers[question.id], answers, true);
}

export function mergeAssessmentAnswers(existing: AssessmentAnswers, patch: AssessmentAnswers): AssessmentAnswers {
  const answerIds = new Set(assessmentQuestions.map(question => question.id));
  for (const id of Object.keys(patch)) if (!answerIds.has(id)) throw new AssessmentInputError("توجد أسئلة غير معروفة.");
  const merged = { ...existing, ...patch };
  // A different salary mode changes the meaning of option IDs a–e. Never carry
  // the old monetary choice silently into the new work pattern.
  if (salaryMode(existing) !== salaryMode(merged) && !("q57" in patch)) delete merged.q57;
  if ("q46" in patch && merged.q47 && !Array.isArray(merged.q47)) {
    const days = Array.isArray(merged.q46) ? merged.q46 : [];
    merged.q47 = Object.fromEntries(Object.entries(merged.q47).filter(([day]) => days.includes(day)));
  }
  for (const question of assessmentQuestions) validateAnswer(question, merged[question.id], merged, false);
  return merged;
}

export function weeklyAvailabilityHours(answers: AssessmentAnswers): number {
  const answer = answers.q47;
  if (!answer || Array.isArray(answer)) return 0;
  const options = assessmentQuestions.find(question => question.id === "q47")!.options;
  const duration = new Map(options.map(option => [option.id, option.durationMinutes ?? 0]));
  return Object.values(answer).reduce((total, slots) => total + slots.reduce((minutes, slot) => minutes + (duration.get(slot) ?? 0), 0), 0) / 60;
}

export type AssessmentAnswerKey = {
  phases: Record<"company" | "field", { weight: number; rawMaximum: number }>;
  answers: { questionId: string; phase: string; correct: string[]; rawPoints: number }[];
};

export function calculateAssessmentScore(answers: AssessmentAnswers, key: AssessmentAnswerKey): AssessmentScore {
  function phaseScore(phase: "company" | "field") {
    const expected = key.answers.filter(item => item.phase === phase);
    const correct = expected.reduce((sum, item) => {
      const actual = answers[item.questionId];
      const exact = Array.isArray(actual) && actual.length === item.correct.length && new Set(actual).size === actual.length && item.correct.every(option => actual.includes(option));
      return sum + (exact ? item.rawPoints : 0);
    }, 0);
    const total = key.phases[phase].rawMaximum;
    const weight = key.phases[phase].weight;
    return { correct, total, weight, points: Math.round(correct / total * weight * 100) / 100 };
  }
  const company = phaseScore("company");
  const field = phaseScore("field");
  const total = Math.round((company.points + field.points) * 100) / 100;
  return { company, field, total, recommendation: total >= 80 ? "interview" : total >= 65 ? "review" : "training" };
}
