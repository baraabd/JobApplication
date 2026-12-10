import { requireReviewer } from "@/lib/reviewer-auth";
import { DEFAULT_CRITERIA, QUESTIONS, STATUS_LABELS, csvCell } from "@/lib/domain";
import { endpoint, workspace } from "@/lib/server";
import type { Candidate } from "@/lib/domain";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return endpoint(async () => {
    const user = await requireReviewer(); const data = await workspace(user) as { candidates: Candidate[] };
    const includeDemo = new URL(request.url).searchParams.get("demo") === "true";
    const header = ["معرّف المرشح", "الاسم", "المدينة", "الهاتف", "البريد الإلكتروني", "سنوات الخبرة", "التوفر", "التعليم", "النبذة", "المهارات", "الحالة", "التقييم من 100", "بيانات تجريبية", "تاريخ الإضافة", "موعد المقابلة", "طريقة المقابلة", "ملاحظات المقابلة", "الملاحظات", ...DEFAULT_CRITERIA.map(c => `${c.name} /5`), ...QUESTIONS.map(q => q.text)];
    const rows = data.candidates.filter(c => c.isDemo === includeDemo).map(c => [c.id, c.fullName, c.city, c.phone, c.email, c.experience, c.availability, c.education, c.summary, c.skills.join("، "), STATUS_LABELS[c.status], c.score, c.isDemo ? "نعم" : "لا", c.createdAt, c.interviewAt, c.interviewType, c.interviewNotes, c.notes.map(n => `${n.createdAt}: ${n.text}`).join("\n"), ...DEFAULT_CRITERIA.map(criterion => c.scores[criterion.id]), ...QUESTIONS.map(q => c.answers[q.id])]);
    const csv = "\uFEFF" + [header, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="elvorance-${includeDemo ? "demo" : "candidates"}.csv"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  });
}
