import { env } from "cloudflare:workers";
import { storage } from "./server";
import type { NotificationRetryResponse, NotificationStatusResponse } from "./assessment-notification-types";

// Server-only transport. Nothing in this module is imported by client components.
const EMAIL_ENDPOINT = "https://api.resend.com/emails";
const REQUEST_TIMEOUT_MS = 6_000;
const LEASE_MS = 60_000;
const RETRY_COOLDOWN_MS = 60_000;
const RETRY_BATCH_SIZE = 4;
const RETRY_CONCURRENCY = 2;
// Resend retains idempotency keys for 24 hours. Stop sooner rather than risk a
// duplicate after an uncertain result or a process restart near that boundary.
const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;

type NotificationSnapshot = { fullName: string; confirmation: string; submittedAt: string };
export type NotificationSubmission = NotificationSnapshot & { id: string; ownerId: string; version: number };
type EmailPayload = { from: string; to: string[]; subject: string; text: string; html: string };
type NotificationRow = {
  assessment_id: string;
  snapshot_json: string;
  payload_json: string | null;
  status: "pending" | "sending" | "accepted" | "failed" | "needs_review";
  attempts: number;
  first_attempt_at: string | null;
  last_attempt_at: string | null;
  lease_token: string | null;
  lease_expires_at: string | null;
  provider_message_id: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  accepted_at: string | null;
};
export type NotificationDispatchResult = {
  processed: boolean;
  outcome: "accepted" | "failed" | "needs_review" | "skipped";
};

function setting(value: unknown): string { return typeof value === "string" ? value.trim() : ""; }
function validEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);
}
function validSender(value: string): boolean {
  if (!value || value.length > 320 || /[\r\n]/.test(value)) return false;
  const bracketed = value.match(/^[^<>]+<([^<>]+)>$/);
  return validEmail(bracketed ? bracketed[1].trim() : value);
}
function configuration() {
  const key = setting(env.RESEND_API_KEY);
  const from = setting(env.RECRUITMENT_EMAIL_FROM);
  const recipient = setting(env.RECRUITMENT_ADMIN_EMAIL);
  const siteUrl = setting(env.RECRUITMENT_SITE_URL);
  const missingConfig: string[] = [];
  if (!key || /[\r\n]/.test(key)) missingConfig.push("RESEND_API_KEY");
  if (!validSender(from)) missingConfig.push("RECRUITMENT_EMAIL_FROM");
  if (!validEmail(recipient)) missingConfig.push("RECRUITMENT_ADMIN_EMAIL");
  try {
    const url = new URL(siteUrl);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("Invalid canonical origin");
  } catch { missingConfig.push("RECRUITMENT_SITE_URL"); }
  return { key, from, recipient, siteUrl, missingConfig, configured: missingConfig.length === 0 };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}
function emailPayload(row: NotificationRow, config: ReturnType<typeof configuration>): EmailPayload {
  const snapshot = JSON.parse(row.snapshot_json) as NotificationSnapshot;
  const reviewUrl = new URL("/admin", config.siteUrl);
  reviewUrl.searchParams.set("application", row.assessment_id);
  const name = snapshot.fullName.replace(/[\r\n\u0000-\u001f]/g, " ").slice(0, 200);
  const submittedLabel = new Intl.DateTimeFormat("ar-u-nu-arab", {
    timeZone: "Europe/Stockholm", dateStyle: "medium", timeStyle: "short",
  }).format(new Date(snapshot.submittedAt));
  const subject = `الفورانس — طلب انضمام جديد ${snapshot.confirmation}`;
  const text = [
    "وصل طلب جديد للانضمام إلى فريق الفورانس الميداني.",
    `اسم المرشح: ${name}`,
    `رقم الطلب: ${snapshot.confirmation}`,
    `وقت الإرسال بتوقيت ستوكهولم: ${submittedLabel}`,
    `مراجعة الطلب والإجابات: ${reviewUrl.href}`,
    "افتح الرابط بحساب الإدارة المخوّل للاطلاع على التفاصيل.",
  ].join("\n\n");
  const html = `<div dir="rtl" lang="ar" style="font-family:Arial,sans-serif;line-height:1.9;color:#243638;max-width:600px;margin:auto;padding:28px"><h1 style="font-size:24px">طلب انضمام جديد إلى الفورانس</h1><p>أرسل مرشح نموذج الانضمام إلى الفريق الميداني، وأصبح طلبه جاهزًا للمراجعة.</p><p><strong>اسم المرشح:</strong> ${escapeHtml(name)}<br><strong>رقم الطلب:</strong> <span dir="ltr">${escapeHtml(snapshot.confirmation)}</span><br><strong>وقت الإرسال بتوقيت ستوكهولم:</strong> ${escapeHtml(submittedLabel)}</p><p><a href="${escapeHtml(reviewUrl.href)}" style="display:inline-block;background:#203b3c;color:white;padding:12px 20px;border-radius:8px;text-decoration:none">مراجعة الطلب في لوحة الإدارة</a></p><p style="font-size:13px;color:#657578">افتح الرابط بحساب الإدارة المخوّل للاطلاع على التفاصيل.</p></div>`;
  return { from: config.from, to: [config.recipient], subject, text, html };
}

// Called only in the same batch as the first successful submission update.
// SELECT guards prevent a stale draft update from enqueuing a different state.
export function enqueueAssessmentNotification(db: D1Database, submission: NotificationSubmission): D1PreparedStatement {
  const snapshot: NotificationSnapshot = { fullName: submission.fullName, confirmation: submission.confirmation, submittedAt: submission.submittedAt };
  return db.prepare(`INSERT INTO assessment_email_notifications
    (assessment_id, snapshot_json, status, attempts, created_at, updated_at)
    SELECT id, ?, 'pending', 0, ?, ? FROM assessments
    WHERE id = ? AND owner_id = ? AND status = 'submitted' AND version = ? AND submitted_at = ?
    ON CONFLICT(assessment_id) DO NOTHING`).bind(
      JSON.stringify(snapshot), submission.submittedAt, submission.submittedAt,
      submission.id, submission.ownerId, submission.version, submission.submittedAt,
    );
}

function retryCutoff(now: number): string { return new Date(now - RETRY_WINDOW_MS).toISOString(); }
function retryReadyBefore(now: number): string { return new Date(now - RETRY_COOLDOWN_MS).toISOString(); }
function retryExpired(row: NotificationRow, now: number): boolean {
  return !!row.first_attempt_at && Date.parse(row.first_attempt_at) <= now - RETRY_WINDOW_MS;
}
const skipped = (): NotificationDispatchResult => ({ processed: false, outcome: "skipped" });

export async function dispatchAssessmentNotification(assessmentId: string): Promise<NotificationDispatchResult> {
  const config = configuration();
  if (!config.configured) return skipped();
  const db = storage();
  const row = await db.prepare("SELECT * FROM assessment_email_notifications WHERE assessment_id = ?").bind(assessmentId).first<NotificationRow>();
  if (!row || row.status === "accepted" || row.status === "needs_review") return skipped();
  const started = Date.now();
  const now = new Date(started).toISOString();
  if (retryExpired(row, started)) {
    const changed = await db.prepare(`UPDATE assessment_email_notifications SET status = 'needs_review',
      last_error = 'IDEMPOTENCY_WINDOW_EXPIRED', lease_token = NULL, lease_expires_at = NULL, updated_at = ?
      WHERE assessment_id = ? AND status NOT IN ('accepted', 'needs_review') AND first_attempt_at <= ?`)
      .bind(now, assessmentId, retryCutoff(started)).run();
    return { processed: changed.meta.changes === 1, outcome: "needs_review" };
  }
  if (row.status === "sending" && row.lease_expires_at && row.lease_expires_at > now) return skipped();
  const token = crypto.randomUUID();
  const payloadJson = row.payload_json ?? JSON.stringify(emailPayload(row, config));
  const claimed = await db.prepare(`UPDATE assessment_email_notifications SET status = 'sending',
    payload_json = COALESCE(payload_json, ?), first_attempt_at = COALESCE(first_attempt_at, ?),
    last_attempt_at = ?, attempts = attempts + 1, lease_token = ?, lease_expires_at = ?, updated_at = ?
    WHERE assessment_id = ? AND (status IN ('pending', 'failed') OR (status = 'sending' AND lease_expires_at <= ?))
    AND (first_attempt_at IS NULL OR first_attempt_at > ?)
    AND (last_attempt_at IS NULL OR last_attempt_at <= ?)`)
    .bind(payloadJson, now, now, token, new Date(started + LEASE_MS).toISOString(), now,
      assessmentId, now, retryCutoff(started), retryReadyBefore(started)).run();
  if (claimed.meta.changes !== 1) return skipped();

  // Re-read the frozen payload belonging to this lease. Configuration changes
  // never alter a request already attempted with this idempotency key.
  const owned = await db.prepare("SELECT payload_json FROM assessment_email_notifications WHERE assessment_id = ? AND lease_token = ?")
    .bind(assessmentId, token).first<{ payload_json: string }>();
  if (!owned) return skipped();
  let outcome: "accepted" | "failed" = "failed";
  let providerId: string | null = null;
  let errorCode: string | null = null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(EMAIL_ENDPOINT, {
      method: "POST", redirect: "error", signal: controller.signal,
      headers: { "Authorization": `Bearer ${config.key}`, "Content-Type": "application/json", "Idempotency-Key": `elvorance-assessment/${assessmentId}` },
      body: owned.payload_json,
    });
    if (!response.ok) errorCode = `PROVIDER_HTTP_${response.status}`;
    else {
      const result: unknown = await response.json();
      if (result && typeof result === "object" && "id" in result && typeof result.id === "string" && result.id.length > 0 && result.id.length <= 200) {
        providerId = result.id; outcome = "accepted";
      } else errorCode = "PROVIDER_RESPONSE_INVALID";
    }
  } catch { errorCode = controller.signal.aborted ? "PROVIDER_TIMEOUT" : "PROVIDER_REQUEST_FAILED"; }
  finally { clearTimeout(timeout); }
  const finished = new Date().toISOString();
  const updated = await db.prepare(`UPDATE assessment_email_notifications SET status = ?, provider_message_id = ?,
    last_error = ?, accepted_at = ?, lease_token = NULL, lease_expires_at = NULL, updated_at = ?
    WHERE assessment_id = ? AND status = 'sending' AND lease_token = ?`)
    .bind(outcome, providerId, errorCode, outcome === "accepted" ? finished : null, finished, assessmentId, token).run();
  return updated.meta.changes === 1 ? { processed: true, outcome } : skipped();
}

export async function notificationStatus(): Promise<NotificationStatusResponse> {
  const config = configuration();
  const started = Date.now();
  const now = new Date(started).toISOString();
  const cutoff = retryCutoff(started);
  const row = await storage().prepare(`SELECT
    COALESCE(SUM(CASE WHEN status = 'accepted' THEN 1 ELSE 0 END), 0) AS accepted,
    COALESCE(SUM(CASE WHEN status = 'needs_review' OR (status <> 'accepted' AND first_attempt_at <= ?) THEN 1 ELSE 0 END), 0) AS needs_review,
    COALESCE(SUM(CASE WHEN status IN ('pending', 'sending') AND (first_attempt_at IS NULL OR first_attempt_at > ?) THEN 1 ELSE 0 END), 0) AS pending,
    COALESCE(SUM(CASE WHEN status = 'failed' AND (first_attempt_at IS NULL OR first_attempt_at > ?) THEN 1 ELSE 0 END), 0) AS failed,
    COALESCE(SUM(CASE WHEN (status IN ('pending', 'failed') OR (status = 'sending' AND lease_expires_at <= ?))
      AND (first_attempt_at IS NULL OR first_attempt_at > ?)
      AND (last_attempt_at IS NULL OR last_attempt_at <= ?) THEN 1 ELSE 0 END), 0) AS retryable
    FROM assessment_email_notifications`).bind(cutoff, cutoff, cutoff, now, cutoff, retryReadyBefore(started))
    .first<{ accepted: number; needs_review: number; pending: number; failed: number; retryable: number }>();
  return {
    configured: config.configured,
    recipient: validEmail(config.recipient) ? config.recipient : null,
    missingConfig: config.missingConfig,
    counts: { pending: row?.pending ?? 0, accepted: row?.accepted ?? 0, failed: row?.failed ?? 0, needsReview: row?.needs_review ?? 0 },
    canRetry: config.configured && (row?.retryable ?? 0) > 0,
  };
}

export async function retryAssessmentNotifications(): Promise<NotificationRetryResponse> {
  const initial = await notificationStatus();
  if (!initial.configured) return { ...initial, processed: 0, accepted: 0, failed: 0, needsReview: 0 };
  const db = storage();
  const started = Date.now();
  const now = new Date(started).toISOString();
  const rows = await db.prepare(`SELECT assessment_id FROM assessment_email_notifications
    WHERE (status IN ('pending', 'failed') OR (status = 'sending' AND lease_expires_at <= ?))
    AND (last_attempt_at IS NULL OR last_attempt_at <= ?)
    ORDER BY created_at, assessment_id LIMIT ?`).bind(now, retryReadyBefore(started), RETRY_BATCH_SIZE).all<{ assessment_id: string }>();
  const totals = { processed: 0, accepted: 0, failed: 0, needsReview: 0 };
  // Two rounds of at most two six-second provider requests leave time for DB
  // work within the admin client's request timeout. Only an authorized POST
  // invokes this retry pass; GETs never dispatch mail or create historical jobs.
  for (let index = 0; index < rows.results.length; index += RETRY_CONCURRENCY) {
    const outcomes = await Promise.all(rows.results.slice(index, index + RETRY_CONCURRENCY).map(async row => {
      try { return await dispatchAssessmentNotification(row.assessment_id); }
      catch { return { processed: false, outcome: "skipped" } as NotificationDispatchResult; }
    }));
    for (const result of outcomes) if (result.processed) {
      totals.processed++;
      if (result.outcome === "accepted") totals.accepted++;
      else if (result.outcome === "failed") totals.failed++;
      else if (result.outcome === "needs_review") totals.needsReview++;
    }
  }
  return { ...await notificationStatus(), ...totals };
}
