import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const candidates = sqliteTable("candidates", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  fullName: text("full_name").notNull(), city: text("city").notNull(), phone: text("phone").notNull(),
  email: text("email").notNull().default(""), experience: integer("experience").notNull().default(0),
  availability: text("availability").notNull(), education: text("education").notNull().default(""),
  summary: text("summary").notNull().default(""), skills: text("skills_json").notNull().default("[]"),
  answers: text("answers_json").notNull().default("{}"), scores: text("scores_json").notNull().default("{}"),
  status: text("status").notNull().default("new"), isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
  demoKey: text("demo_key"), createdAt: text("created_at").notNull(), updatedAt: text("updated_at").notNull(),
  version: integer("version").notNull().default(1), mutationKey: text("mutation_key").notNull(),
  interviewAt: text("interview_at"), interviewType: text("interview_type"), interviewNotes: text("interview_notes"),
  consentAt: text("consent_at").notNull(), consentVersion: text("consent_version").notNull().default("recruitment-v1"),
}, (table) => [index("candidates_owner_created").on(table.ownerId, table.createdAt), uniqueIndex("candidates_owner_demo").on(table.ownerId, table.demoKey)]);

export const notes = sqliteTable("candidate_notes", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(),
  candidateId: text("candidate_id").notNull().references(() => candidates.id, { onDelete: "cascade" }),
  body: text("body").notNull(), createdAt: text("created_at").notNull(),
}, (table) => [index("notes_owner_candidate").on(table.ownerId, table.candidateId)]);

export const criteriaSettings = sqliteTable("criteria_settings", {
  ownerId: text("owner_id").primaryKey(), criteriaJson: text("criteria_json").notNull(), updatedAt: text("updated_at").notNull(),
});

export const auditEvents = sqliteTable("audit_events", {
  id: text("id").primaryKey(), ownerId: text("owner_id").notNull(), candidateId: text("candidate_id"),
  action: text("action").notNull(), detailsJson: text("details_json").notNull().default("{}"), createdAt: text("created_at").notNull(),
}, (table) => [index("audit_owner_created").on(table.ownerId, table.createdAt)]);

export const idempotencyKeys = sqliteTable("idempotency_keys", {
  ownerId: text("owner_id").notNull(), key: text("request_key").notNull(), requestHash: text("request_hash").notNull(),
  candidateId: text("candidate_id").notNull(), createdAt: text("created_at").notNull(),
}, (table) => [primaryKey({ columns: [table.ownerId, table.key] })]);

// Applicant assessments are distinct from the recruiter's manual candidate records.
// The platform identity owns exactly one assessment attempt in this version.
export const assessments = sqliteTable("assessments", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().default(""),
  // Nullable for previously submitted applications. New applications require a
  // validated international phone number at the API boundary.
  phoneE164: text("phone_e164"),
  phoneCountry: text("phone_country"),
  status: text("status").notNull().default("draft"),
  answersJson: text("answers_json").notNull().default("{}"),
  stagesJson: text("stages_json").notNull().default("{}"),
  primaryRegion: text("primary_region").notNull(),
  alternativeRegionsJson: text("alternative_regions_json").notNull().default("[]"),
  gradeJson: text("grade_json"),
  confirmation: text("confirmation"),
  submittedAt: text("submitted_at"),
  consentAt: text("consent_at").notNull(),
  contentVersion: text("content_version").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  version: integer("version").notNull().default(1),
}, (table) => [uniqueIndex("assessments_owner").on(table.ownerId), index("assessments_status_created").on(table.status, table.createdAt)]);

// One durable event per newly submitted assessment. No migration backfill.
// The provider request is frozen at its first attempt and reused for retries.
export const assessmentEmailNotifications = sqliteTable("assessment_email_notifications", {
  assessmentId: text("assessment_id").primaryKey().references(() => assessments.id, { onDelete: "cascade" }),
  snapshotJson: text("snapshot_json").notNull(),
  payloadJson: text("payload_json"),
  status: text("status").notNull().default("pending"),
  attempts: integer("attempts").notNull().default(0),
  firstAttemptAt: text("first_attempt_at"),
  lastAttemptAt: text("last_attempt_at"),
  leaseToken: text("lease_token"),
  leaseExpiresAt: text("lease_expires_at"),
  providerMessageId: text("provider_message_id"),
  lastError: text("last_error"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  acceptedAt: text("accepted_at"),
}, (table) => [index("assessment_email_status_created").on(table.status, table.createdAt)]);
