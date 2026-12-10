import { requireReviewer } from "@/lib/reviewer-auth";
import { demoCandidates } from "@/lib/demo";
import { auditStatement, body, endpoint, initializeStatement, insertCandidateStatement, json, storage, workspace } from "@/lib/server";
import { demoSchema } from "@/lib/validation";
export async function POST(request: Request) {
  return endpoint(async () => {
    const user = await requireReviewer(); const input = await body(request, demoSchema); const now = new Date();
    const db = storage(); const statements = [initializeStatement(user.id, now.toISOString())];
    if (input.action === "reset") statements.push(db.prepare("DELETE FROM candidates WHERE owner_id = ? AND is_demo = 1").bind(user.id));
    for (const candidate of demoCandidates(user.id, now)) {
      statements.push(insertCandidateStatement(candidate, true));
      statements.push(db.prepare("INSERT INTO candidate_notes (id, owner_id, candidate_id, body, created_at) SELECT ?, ?, id, ?, ? FROM candidates WHERE owner_id = ? AND id = ?").bind(crypto.randomUUID(), user.id, "هذا ملف توضيحي افتراضي، ودرجاته أمثلة لتجربة أدوات التقييم وليست توصية بتوظيف شخص حقيقي.", now.toISOString(), user.id, candidate.id));
    }
    statements.push(auditStatement(user.id, null, input.action === "reset" ? "demo_reset" : "demo_seed", { demonstrationOnly: true }, now.toISOString()));
    await db.batch(statements);
    return json(await workspace(user));
  });
}
