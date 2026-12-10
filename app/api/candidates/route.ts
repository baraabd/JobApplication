import { requireReviewer } from "@/lib/reviewer-auth";
import { ApiError, auditStatement, body, endpoint, getCandidate, hash, initializeStatement, insertCandidateStatement, json, storage } from "@/lib/server";
import { createCandidateSchema } from "@/lib/validation";

export async function POST(request: Request) {
  return endpoint(async () => {
    const user = await requireReviewer(); const input = await body(request, createCandidateSchema);
    const key = request.headers.get("idempotency-key");
    if (key && !/^[a-zA-Z0-9_-]{8,128}$/.test(key)) throw new ApiError(422, "معرّف الطلب غير صالح.", "INVALID_IDEMPOTENCY_KEY");
    const requestHash = await hash(input); const db = storage();
    async function replay() {
      if (!key) return null;
      const saved = await db.prepare("SELECT request_hash, candidate_id FROM idempotency_keys WHERE owner_id = ? AND request_key = ?").bind(user.id, key).first<{ request_hash: string; candidate_id: string }>();
      if (!saved) return null;
      if (saved.request_hash !== requestHash) throw new ApiError(409, "سبق استخدام معرّف الطلب لبيانات مختلفة. أعد فتح نموذج الإضافة.", "IDEMPOTENCY_CONFLICT");
      try { return json({ candidate: await getCandidate(user.id, saved.candidate_id), replayed: true }); }
      catch (error) { if (error instanceof ApiError && error.status === 404) throw new ApiError(410, "حُذف المرشح المرتبط بهذا الطلب. ابدأ نموذجًا جديدًا لإضافته مجددًا.", "CANDIDATE_DELETED"); throw error; }
    }
    const previous = await replay(); if (previous) return previous;
    const now = new Date().toISOString(); const id = crypto.randomUUID();
    const statements = [
      initializeStatement(user.id, now),
      insertCandidateStatement({ ...input, id, ownerId: user.id, scores: {}, status: "new", isDemo: false, demoKey: null, createdAt: now }),
      auditStatement(user.id, id, "candidate_created", { consentVersion: "recruitment-v1", source: "recruiter_entry" }, now),
    ];
    if (key) statements.push(db.prepare("INSERT INTO idempotency_keys (owner_id, request_key, request_hash, candidate_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(user.id, key, requestHash, id, now));
    try { await db.batch(statements); }
    catch (error) { const repeated = await replay(); if (repeated) return repeated; throw error; }
    return json({ candidate: await getCandidate(user.id, id) }, 201);
  });
}
