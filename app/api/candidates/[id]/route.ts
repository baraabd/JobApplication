import { requireReviewer } from "@/lib/reviewer-auth";
import { calculateScore } from "@/lib/domain";
import { ApiError, body, candidateRow, endpoint, getCandidate, json, settings, storage } from "@/lib/server";
import { deleteCandidateSchema, patchCandidateSchema } from "@/lib/validation";
type RouteContext = { params: Promise<{ id: string }> };
export const dynamic = "force-dynamic";
export async function GET(_request: Request, context: RouteContext) {
  return endpoint(async () => { const user = await requireReviewer(); return json({ candidate: await getCandidate(user.id, (await context.params).id) }); });
}
export async function PATCH(request: Request, context: RouteContext) {
  return endpoint(async () => {
    const user = await requireReviewer(); const input = await body(request, patchCandidateSchema); const { id } = await context.params;
    const current = await candidateRow(user.id, id);
    if (current.version !== input.version) throw new ApiError(409, "عُدّل هذا الملف في جلسة أخرى. حدّث البيانات ثم أعد المحاولة.", "VERSION_CONFLICT");
    const status = input.status ?? current.status;
    if (status !== current.status && (status === "hired" || status === "rejected") && (!input.note || input.note.length < 10)) throw new ApiError(422, "دوّن سبب القرار في ملاحظة من 10 أحرف على الأقل.", "DECISION_NOTE_REQUIRED");
    const scores = input.scores === undefined ? JSON.parse(current.scores_json) : input.scores;
    if (status === "hired" && calculateScore(scores, (await settings(user.id)).criteria) === null) throw new ApiError(422, "أكمل تقييم المعايير الخمسة قبل تأكيد الاختيار، أو أعد الحالة إلى قيد التقييم.", "ASSESSMENT_INCOMPLETE");
    const interviewAt = input.interviewAt === undefined ? current.interview_at : input.interviewAt;
    const interviewType = input.interviewType === undefined ? current.interview_type : input.interviewType;
    const interviewNotes = input.interviewNotes === undefined ? current.interview_notes : input.interviewNotes;
    if (status === "interview" && (!interviewAt || !interviewType)) throw new ApiError(422, "حدد موعد المقابلة وطريقتها قبل نقل المرشح إلى المقابلات.", "INTERVIEW_DETAILS_REQUIRED");
    const answers = { ...JSON.parse(current.answers_json), ...input.answers };
    const now = new Date().toISOString(); const mutationKey = crypto.randomUUID(); const db = storage();
    const statements = [db.prepare("UPDATE candidates SET full_name = ?, city = ?, phone = ?, email = ?, experience = ?, availability = ?, education = ?, skills_json = ?, status = ?, scores_json = ?, answers_json = ?, summary = ?, interview_at = ?, interview_type = ?, interview_notes = ?, updated_at = ?, version = version + 1, mutation_key = ? WHERE owner_id = ? AND id = ? AND version = ?").bind(
      input.fullName ?? current.full_name, input.city ?? current.city, input.phone ?? current.phone, input.email ?? current.email,
      input.experience ?? current.experience, input.availability ?? current.availability, input.education ?? current.education,
      input.skills === undefined ? current.skills_json : JSON.stringify(input.skills),
      status, JSON.stringify(scores), JSON.stringify(answers), input.summary ?? current.summary, interviewAt, interviewType, interviewNotes, now, mutationKey, user.id, id, input.version,
    )];
    if (input.note) statements.push(db.prepare("INSERT INTO candidate_notes (id, owner_id, candidate_id, body, created_at) SELECT ?, ?, id, ?, ? FROM candidates WHERE owner_id = ? AND id = ? AND mutation_key = ?").bind(crypto.randomUUID(), user.id, input.note, now, user.id, id, mutationKey));
    const details = {
      fromVersion: input.version, toVersion: input.version + 1, changedFields: Object.keys(input).filter(key => key !== "version"),
      statusBefore: current.status, statusAfter: status,
      ...(input.scores ? { scoresBefore: JSON.parse(current.scores_json), scoresAfter: scores } : {}),
      ...(input.note ? { noteAdded: true } : {}),
    };
    statements.push(db.prepare("INSERT INTO audit_events (id, owner_id, candidate_id, action, details_json, created_at) SELECT ?, ?, id, ?, ?, ? FROM candidates WHERE owner_id = ? AND id = ? AND mutation_key = ?").bind(crypto.randomUUID(), user.id, "candidate_updated", JSON.stringify(details), now, user.id, id, mutationKey));
    const result = await db.batch(statements);
    if (!result[0].meta.changes) throw new ApiError(409, "عُدّل هذا الملف في جلسة أخرى. حدّث البيانات ثم أعد المحاولة.", "VERSION_CONFLICT");
    return json({ candidate: await getCandidate(user.id, id) });
  });
}
export async function DELETE(request: Request, context: RouteContext) {
  return endpoint(async () => {
    const user = await requireReviewer(); const input = await body(request, deleteCandidateSchema); const { id } = await context.params;
    const current = await candidateRow(user.id, id);
    if (current.version !== input.version) throw new ApiError(409, "عُدّل هذا الملف في جلسة أخرى. حدّث البيانات قبل الحذف.", "VERSION_CONFLICT");
    const db = storage(); const now = new Date().toISOString();
    const result = await db.batch([
      db.prepare("INSERT INTO audit_events (id, owner_id, candidate_id, action, details_json, created_at) SELECT ?, ?, id, 'candidate_deleted', ?, ? FROM candidates WHERE owner_id = ? AND id = ? AND version = ?").bind(crypto.randomUUID(), user.id, JSON.stringify({ version: input.version, isDemo: Boolean(current.is_demo) }), now, user.id, id, input.version),
      db.prepare("DELETE FROM candidates WHERE owner_id = ? AND id = ? AND version = ?").bind(user.id, id, input.version),
    ]);
    if (!result[1].meta.changes) throw new ApiError(409, "عُدّل هذا الملف في جلسة أخرى. حدّث البيانات قبل الحذف.", "VERSION_CONFLICT");
    return json({ deleted: true, id });
  });
}
