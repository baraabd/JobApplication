import { env } from "cloudflare:workers";
import type { ZodTypeAny, output } from "zod";
import { getChatGPTUser } from "../app/chatgpt-auth";
import { calculateScore, DEFAULT_CRITERIA, type Candidate, type CandidateStatus, type Criterion, type Note } from "./domain";

export type Actor = { id: string; name: string };
export class ApiError extends Error {
  status: number; code: string;
  constructor(status: number, message: string, code = "REQUEST_ERROR") { super(message); this.status = status; this.code = code; }
}
export function storage(): D1Database {
  if (!env.DB) throw new ApiError(503, "قاعدة البيانات غير متاحة مؤقتًا. أعد المحاولة بعد قليل.", "DATABASE_UNAVAILABLE");
  return env.DB;
}
export async function actor(): Promise<Actor> {
  const user = await getChatGPTUser();
  if (user) return { id: user.userId, name: user.displayName };
  if (process.env.NODE_ENV === "development") return { id: "local-reviewer", name: "إدارة التوظيف" };
  throw new ApiError(401, "سجّل الدخول للوصول إلى مساحة التوظيف الخاصة بك.", "AUTH_REQUIRED");
}
export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Vary": "Cookie, oai-authenticated-user-id" } });
}
export async function endpoint(work: () => Promise<Response>): Promise<Response> {
  try { return await work(); }
  catch (error) {
    if (error instanceof ApiError) return json({ error: error.message, code: error.code }, error.status);
    console.error("Recruitment request failed", error instanceof Error ? error.message : "Unknown server error");
    return json({ error: "تعذر حفظ أو تحميل البيانات الآن. أعد المحاولة، ولن تفقد البيانات المحفوظة.", code: "INTERNAL_ERROR" }, 500);
  }
}
export function requireSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || request.headers.get("sec-fetch-site") === "cross-site") throw new ApiError(403, "تعذر التحقق من مصدر الطلب. أعد تحميل الصفحة.", "ORIGIN_REJECTED");
  try {
    if (new URL(origin).origin !== new URL(request.url).origin) throw new Error("Origin mismatch");
  } catch { throw new ApiError(403, "تعذر التحقق من مصدر الطلب. أعد تحميل الصفحة.", "ORIGIN_REJECTED"); }
}
export async function body<S extends ZodTypeAny>(request: Request, schema: S): Promise<output<S>> {
  requireSameOrigin(request);
  if (request.headers.get("content-type")?.toLowerCase().split(";")[0].trim() !== "application/json") throw new ApiError(415, "صيغة الطلب غير مدعومة.", "JSON_REQUIRED");
  const limit = 131072;
  if (Number(request.headers.get("content-length")) > limit) throw new ApiError(413, "حجم الطلب أكبر من المسموح.", "BODY_TOO_LARGE");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "بيانات الطلب مفقودة.", "INVALID_JSON");
  const chunks: Uint8Array[] = []; let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > limit) { await reader.cancel(); throw new ApiError(413, "حجم الطلب أكبر من المسموح.", "BODY_TOO_LARGE"); }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ApiError(400, "بيانات الطلب غير صالحة.", "INVALID_JSON"); }
  const result = schema.safeParse(value);
  if (!result.success) throw new ApiError(422, result.error.issues[0]?.message || "راجع البيانات المدخلة.", "VALIDATION_ERROR");
  return result.data;
}

export type CandidateRow = {
  id: string; owner_id: string; full_name: string; city: string; phone: string; email: string; experience: number;
  availability: string; education: string; summary: string; skills_json: string; answers_json: string; scores_json: string;
  status: CandidateStatus; is_demo: number; demo_key: string | null; created_at: string; updated_at: string; version: number;
  mutation_key: string; interview_at: string | null; interview_type: string | null; interview_notes: string | null;
};
type NoteRow = { id: string; candidate_id: string; body: string; created_at: string };

export function candidateFromRow(row: CandidateRow, criteria: Criterion[], notes: Note[] = []): Candidate {
  const scores: Record<string, number> = JSON.parse(row.scores_json);
  return {
    id: row.id, fullName: row.full_name, city: row.city, phone: row.phone, email: row.email, experience: row.experience,
    availability: row.availability, education: row.education, summary: row.summary, skills: JSON.parse(row.skills_json),
    answers: JSON.parse(row.answers_json), scores, score: calculateScore(scores, criteria), status: row.status,
    isDemo: Boolean(row.is_demo), createdAt: row.created_at, updatedAt: row.updated_at, version: row.version,
    interviewAt: row.interview_at, interviewType: row.interview_type, interviewNotes: row.interview_notes, notes,
  };
}
export async function settings(ownerId: string): Promise<{ criteria: Criterion[]; initialized: boolean }> {
  const row = await storage().prepare("SELECT criteria_json FROM criteria_settings WHERE owner_id = ?").bind(ownerId).first<{ criteria_json: string }>();
  return { criteria: row ? JSON.parse(row.criteria_json) : DEFAULT_CRITERIA, initialized: !!row };
}
export function initializeStatement(ownerId: string, now: string): D1PreparedStatement {
  return storage().prepare("INSERT INTO criteria_settings (owner_id, criteria_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO NOTHING").bind(ownerId, JSON.stringify(DEFAULT_CRITERIA), now);
}
export async function candidateRow(ownerId: string, id: string): Promise<CandidateRow> {
  const row = await storage().prepare("SELECT * FROM candidates WHERE owner_id = ? AND id = ?").bind(ownerId, id).first<CandidateRow>();
  if (!row) throw new ApiError(404, "لم يُعثر على المرشح في مساحة التوظيف الخاصة بك.", "NOT_FOUND");
  return row;
}
export async function getCandidate(ownerId: string, id: string): Promise<Candidate> {
  const [row, config, noteRows] = await Promise.all([
    candidateRow(ownerId, id), settings(ownerId),
    storage().prepare("SELECT id, candidate_id, body, created_at FROM candidate_notes WHERE owner_id = ? AND candidate_id = ? ORDER BY created_at DESC, id DESC").bind(ownerId, id).all<NoteRow>(),
  ]);
  return candidateFromRow(row, config.criteria, noteRows.results.map(n => ({ id: n.id, text: n.body, createdAt: n.created_at })));
}
export async function workspace(user: Actor): Promise<unknown> {
  const [rows, config, noteRows] = await Promise.all([
    storage().prepare("SELECT * FROM candidates WHERE owner_id = ? ORDER BY created_at DESC, id DESC LIMIT 5001").bind(user.id).all<CandidateRow>(),
    settings(user.id),
    storage().prepare("SELECT id, candidate_id, body, created_at FROM candidate_notes WHERE owner_id = ? ORDER BY created_at DESC, id DESC").bind(user.id).all<NoteRow>(),
  ]);
  if (rows.results.length > 5000) throw new ApiError(413, "تجاوزت مساحة العمل حجم العرض الحالي. تواصل مع الإدارة لتفعيل عرض الصفحات.", "WORKSPACE_LIMIT");
  const notesByCandidate = new Map<string, Note[]>();
  for (const row of noteRows.results) {
    const list = notesByCandidate.get(row.candidate_id) ?? [];
    list.push({ id: row.id, text: row.body, createdAt: row.created_at });
    notesByCandidate.set(row.candidate_id, list);
  }
  return { candidates: rows.results.map(row => candidateFromRow(row, config.criteria, notesByCandidate.get(row.id))), criteria: config.criteria, initialized: config.initialized, user: { name: user.name }, serverTime: new Date().toISOString() };
}
export function auditStatement(ownerId: string, candidateId: string | null, action: string, details: unknown, now: string): D1PreparedStatement {
  return storage().prepare("INSERT INTO audit_events (id, owner_id, candidate_id, action, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(crypto.randomUUID(), ownerId, candidateId, action, JSON.stringify(details), now);
}

export type InsertCandidate = {
  id: string; ownerId: string; fullName: string; city: string; phone: string; email: string; experience: number;
  availability: string; education: string; summary: string; skills: string[]; answers: Record<string, string>;
  scores: Record<string, number>; status: CandidateStatus; isDemo: boolean; demoKey: string | null; createdAt: string;
  interviewAt?: string | null; interviewType?: string | null; interviewNotes?: string | null;
};
export function insertCandidateStatement(candidate: InsertCandidate, ignoreDuplicate = false): D1PreparedStatement {
  return storage().prepare(`INSERT ${ignoreDuplicate ? "OR IGNORE" : ""} INTO candidates
    (id, owner_id, full_name, city, phone, email, experience, availability, education, summary, skills_json, answers_json, scores_json, status, is_demo, demo_key, created_at, updated_at, version, mutation_key, interview_at, interview_type, interview_notes, consent_at, consent_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, 'recruitment-v1')`).bind(
      candidate.id, candidate.ownerId, candidate.fullName, candidate.city, candidate.phone, candidate.email, candidate.experience,
      candidate.availability, candidate.education, candidate.summary, JSON.stringify(candidate.skills), JSON.stringify(candidate.answers),
      JSON.stringify(candidate.scores), candidate.status, candidate.isDemo ? 1 : 0, candidate.demoKey,
      candidate.createdAt, candidate.createdAt, crypto.randomUUID(), candidate.interviewAt ?? null, candidate.interviewType ?? null, candidate.interviewNotes ?? null, candidate.createdAt,
    );
}
export async function hash(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}
