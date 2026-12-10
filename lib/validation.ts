import { z } from "zod";
import { CRITERION_IDS, QUESTIONS, STATUS_LABELS } from "./domain";
const shortText = (min: number, max: number) => z.string().trim().min(min, `أدخل ${min} أحرف على الأقل.`).max(max, `الحد الأقصى ${max} حرفًا.`);
const questionIds = new Set(QUESTIONS.map(q => q.id));
export const answersSchema = z.record(z.string(), shortText(0, 4000)).refine(values => Object.keys(values).every(key => questionIds.has(key)), "توجد أسئلة غير معروفة.");
export const scoresSchema = z.record(z.string(), z.number().int().min(1).max(5)).refine(values => Object.keys(values).every(key => CRITERION_IDS.includes(key as typeof CRITERION_IDS[number])), "توجد معايير غير معروفة.");
export const createCandidateSchema = z.object({
  fullName: shortText(3, 120), city: shortText(2, 80),
  phone: shortText(7, 30).regex(/^\+?[0-9\s().-]{7,30}$/, "أدخل رقم هاتف صحيحًا بالأرقام الإنجليزية.").refine(v => v.replace(/\D/g, "").length >= 7 && v.replace(/\D/g, "").length <= 15, "رقم الهاتف يجب أن يحتوي على 7 إلى 15 رقمًا."),
  email: z.union([z.literal(""), z.string().trim().email("أدخل بريدًا إلكترونيًا صحيحًا.").max(254)]).default(""),
  experience: z.number().int().min(0).max(50), availability: shortText(2, 80),
  education: shortText(0, 160).default(""), summary: shortText(0, 6000).default(""),
  skills: z.array(shortText(1, 60)).max(12).default([]), answers: answersSchema.default({}),
  consent: z.literal(true, { error: "يجب تأكيد الموافقة على حفظ البيانات لأغراض التوظيف." }),
}).strict();
// PATCH omission means no change. Remove create-time defaults before making
// fields optional: Zod 4 otherwise applies defaults even inside .optional().
export const patchCandidateSchema = z.object({
  version: z.number().int().min(1),
  fullName: createCandidateSchema.shape.fullName.optional(),
  city: createCandidateSchema.shape.city.optional(),
  phone: createCandidateSchema.shape.phone.optional(),
  email: createCandidateSchema.shape.email.unwrap().optional(),
  experience: createCandidateSchema.shape.experience.optional(),
  availability: createCandidateSchema.shape.availability.optional(),
  education: createCandidateSchema.shape.education.unwrap().optional(),
  skills: createCandidateSchema.shape.skills.unwrap().optional(),
  status: z.enum(Object.keys(STATUS_LABELS) as [keyof typeof STATUS_LABELS, ...(keyof typeof STATUS_LABELS)[]]).optional(),
  scores: scoresSchema.optional(), note: shortText(1, 6000).optional(), answers: answersSchema.optional(), summary: shortText(0, 6000).optional(),
  interviewAt: z.string().datetime({ offset: true }).nullable().optional(), interviewType: shortText(2, 60).nullable().optional(), interviewNotes: shortText(0, 6000).nullable().optional(),
}).strict().refine(data => Object.keys(data).some(key => key !== "version"), "لا توجد تغييرات لحفظها.");
export const deleteCandidateSchema = z.object({ version: z.number().int().min(1) }).strict();
export const demoSchema = z.object({ action: z.enum(["seed", "reset"]) }).strict();
export const criteriaSchema = z.object({ criteria: z.array(z.object({
  id: z.enum(CRITERION_IDS), name: shortText(2, 100), description: shortText(2, 500), weight: z.number().int().min(1).max(96),
}).strict()).length(5) }).strict().superRefine((data, context) => {
  if (new Set(data.criteria.map(c => c.id)).size !== 5) context.addIssue({ code: "custom", message: "يجب تضمين كل معيار مرة واحدة." });
  if (data.criteria.reduce((sum, c) => sum + c.weight, 0) !== 100) context.addIssue({ code: "custom", message: "يجب أن يكون مجموع الأوزان 100%." });
});
