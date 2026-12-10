# Recruitment data and assessment

The Site contains the 60-question applicant form at `/` and `/apply`, the protected submitted-application inbox at `/admin`, and the original manual recruiter workspace at `/workspace`.

Sites supplies hosted authentication. Applicant and manual-workspace operations are scoped to the stable authenticated user ID. Administrative review is a separate, explicit server permission for submitted assessments. A development identity is available only when `NODE_ENV=development`; production rejects missing identity. No first-visitor administrative bootstrap is used.

The current audience is owner-private. Changing the hosting audience does not grant admin permission. Authorized reviewers use the submitted-application inbox; submitted records are not duplicated into the manual candidate workspace.

## Applicant records

The [Drizzle schema](../db/schema.ts) adds `assessments` through `drizzle/0001_glamorous_khan.sql`. Each user has one attempt in this content version. D1 stores the account-derived name, required phone in E.164 with ISO country, optional applicant-entered contact email, consent time, content version, choice answers, primary/alternative sectors, stage state, optimistic version, status, score and receipt. This is separate from the manual `candidates` table.

The [public question bank](../lib/assessment-data/questions.json) contains 60 questions. Answers are selected options; availability is a day-to-time-slot mapping. There are no free-text questionnaire answers. Account identity supplies the name; required phone and optional contact email are entered separately before the questionnaire. The age question includes “أفضل عدم الإجابة”, making age-band disclosure optional; age does not affect scoring.

[Shared response types](../lib/assessment-types.ts) define the contract. [Domain validation](../lib/assessment-domain.ts) checks question IDs, allowed choices, selection limits, exclusive options, salary variants and availability. Drafts may contain an incomplete multiple-selection answer; completion enforces the required count.

Phone contact is added by the additive migration `0003_purple_fat_cobra.sql`. Its two nullable columns preserve old submitted records without inventing phone numbers; new records require phone through API validation. Draft PATCH requires phone and country together if either changes. Blank email is accepted and does not fall back to account email. Legacy draft submissions require a phone; retries of historical submitted receipts remain unchanged. See [phone contact](phone-contact.md) for country detection and normalization.

## Stages, deadlines and concurrency

The [server handler](../lib/assessment-server.ts) owns transitions and deadlines.

| Stage | Questions | Timer | Skill score |
| --- | --- | --- | --- |
| `company` | q01–q10 | Six minutes | 30% |
| `profile` | q11–q28 | Untimed | None |
| `field` | q29–q44 | Sixteen minutes | 70% |
| `schedule` | q45–q54 | Untimed | None |
| `final` | q55–q60 | Untimed | None |

Starting a stage persists its start time and a deadline derived from that exact timestamp where applicable. Retrying cannot restart it. Later stages require previous completion. Clients cannot supply or change timestamps.

Completed scored stages are locked. Saves arriving after a deadline are rejected. GET after expiry persists completion using the deadline and retains previously saved answers; this can increment the returned version. Unanswered timed questions earn no points, but expiry permits progression.

Unscored stages remain editable until submission. Their required answers are validated again at submission. A salary mode change clears the old salary answer unless a deliberate replacement is provided. Removed available days lose their time slots. Weekly totals describe availability and do not themselves create an approved work schedule.

Updates compare owner, ID, draft status and integer `version`. Conflicting stale or simultaneous writes return 409 instead of overwriting data. Responses include server time and the authoritative saved application. The frontend must surface conflicts and reconcile saved state.

## Score and submission

The answer key is imported only by server modules from `lib/assessment-private/answer-key.json`; it is absent from public question content and applicant API responses. Only the protected admin detail endpoint exposes question-level scoring feedback for submitted applications. Ten knowledge and sixteen field questions each earn one raw point for an exact match. Multiple-selection answers must match the complete correct set. There is no negative marking.

Company points normalize to 30; field points normalize to 70. The combined score is rounded to two decimals. Profile, age, education, transport, availability, start date and salary do not change it. Suggested bands are interview at 80+, review at 65–79.99 and training below 65. These are not automatic employment decisions. Applicants see their saved scores after submission without question-by-question answer feedback. Authorized reviewers can inspect that feedback through the admin detail endpoint.

Submission requires a valid persisted phone and country, completed prior stages, complete unscored answers, `q60: ["a"]` and `confirmed: true`. Choosing review or clarification retains a draft; the choice can be revised later. Submission atomically saves status, score, completion, timestamp and receipt. A successful retry returns the same receipt, including after a lost response. Submitted answers are immutable through these endpoints.

## Applicant API

Responses are private and uncached. Mutations require JSON, same-origin browser context, a maximum 128 KiB body and server validation. Unknown fields are rejected. SQL is parameterized.

| Endpoint | Contract |
| --- | --- |
| `GET /api/assessment` | Actor's application or `null`, account name/email, suggested `countryHint` and server time; persists timed expiry when necessary. |
| `POST /api/assessment` | `{consent:true, primaryRegion, alternativeRegions?, phone, phoneCountry, email?}`; creates or returns the existing attempt. |
| `PATCH /api/assessment` | `{version, answers?, primaryRegion?, alternativeRegions?, phone?, phoneCountry?, email?}`; merges validated draft changes. Unchanged locked answers may accompany a save; changes to them are rejected. |
| `POST /api/assessment/stage` | `{version, stageId, action:"start"|"complete"}`; enforces order, deadlines and completion. Retries return the saved transition. |
| `POST /api/assessment/submit` | `{version, confirmed:true}`; submits once and returns the saved receipt on retries. |

Region IDs are `s01`–`s18`. Up to two alternatives must be distinct and different from the primary. Annex areas are informational and need separate approval. The sectors do not assert official boundaries or automatically assign a field territory.

## Administrative review

`RECRUITMENT_ADMIN_USER_IDS` is a secret server runtime variable containing a comma-separated list of exact Site-scoped authenticated user IDs. The API checks this allowlist before querying any applicant results. Use verified Site identity values, not email addresses, native account IDs, query parameters or a first-visitor rule. An empty or missing production allowlist grants no administrative access. The development-only fallback is the explicit `local-reviewer` identity; it does not apply in production. Deploy a new version to apply runtime configuration changes.

| Endpoint | Contract |
| --- | --- |
| `GET /api/admin/access` | Reports `canReview` and safe reviewer display data; the frontend uses this to show admin links. This does not replace authorization on other endpoints. |
| `GET /api/admin/assessments` | Bounded, paginated submitted-only results; supports `page`, `pageSize`, `q` (name/phone/email/receipt), `region` and `minScore`. |
| `GET /api/admin/assessments/:id` | One submitted application, its saved score, and readable selected options with question-level grading. Drafts are excluded. |

The inbox can read submitted applications across applicant identities only after the explicit server permission check. Applicant endpoints remain owner-scoped. Admin responses are private and uncached; filters use parameterized SQL. Application review provides no automatic acceptance/rejection or candidate edits. The protected email-status panel also permits an explicit retry of pending administrator notifications; details are in [submission email](submission-email.md). The displayed score is the persisted score from submission, separate from a human hiring decision.

All manual recruiter APIs require the same explicit reviewer allowlist before any SQL. Manual candidate records remain independently owner-scoped between authorized reviewers; reviewer authority does not grant access to another reviewer's manual records, notes or settings. Anonymous callers receive 401 and ordinary signed-in applicants receive 403. The `/admin` and `/workspace` pages also check reviewer permission on the server and provide an explicit top-level sign-in link when needed.

## Preserved manual workspace

D1 continues to store manual candidate profiles, interview answers, ratings, status, interviews, consent, notes, criteria, idempotency receipts and audit history. Schema changes are migrations, never request-time table creation. Candidate deletion cascades notes; audit and idempotency history prevent a deleted create request from resurrecting a record.

The original 15-question bank and five manually rated competencies remain independent. Default weights are 20% each; a complete manual score is `sum(weight × rating / 5)`, rounded to one decimal. Missing ratings produce `null`. Selection needs all ratings and a documented reason; rejection needs a reason. These changes are audited.

The original manual profile form does not collect age. The new applicant form permits age-band disclosure with a “prefer not to answer” option. Neither scoring system uses age, gender, marital status, nationality or health as a criterion.

Preserved endpoints:

- `GET /api/workspace`: owner candidates, criteria, initialized flag, name and server time; no seeding.
- `POST /api/demo`: idempotent seed/reset of marked fictional records, preserving real records.
- `POST /api/candidates`: authorized manual entry with consent; optional `Idempotency-Key` prevents duplicate retries.
- `GET /api/candidates/:id`: one owner-scoped record.
- `PATCH /api/candidates/:id`: current version required; profile, status, ratings, answers, notes and interviews. Update, note and audit use one D1 batch.
- `DELETE /api/candidates/:id`: current version required; deletion and audit use one batch.
- `PUT /api/criteria`: five fixed IDs and positive integer weights totaling 100; audited.
- `GET /api/export`: escaped UTF-8 BOM CSV; `?demo=true` separates fictional data.
- `GET /api/health`: database connectivity, no candidate data.

Saving interviews sends no message or calendar invitation. Current manual workspace display caps at 5,000 records with an explicit error. High-volume pagination and shared reviewer roles for manual candidate records are not implemented; submitted assessments use their separate protected, paginated inbox.

## Verification — 25 November 2026

`node --test tests/assessment.test.mjs tests/backend.test.mjs` passed 13 tests. Four assessment tests run actual API handlers against SQLite through a small D1 adapter without production calls. They cover authentication, origin/consent validation, persistence, isolation, choices, stage order, immutable timers, expiry, required answers, version conflicts, simultaneous saves, dependencies, grading and idempotent confirmed submission. Nine original tests cover manual grading, validation, criterion completeness and CSV escaping.

TypeScript and the official Sites build passed. All 25 client assets were checked: no answer-key paths/records, key-specific fields or server grading function appeared. The local database was confirmed empty before applying migrations 0000 and 0001 successfully.

Desktop browser QA traversed and answered all 60 questions and confirmed persistence after reload, unchanged deadlines, scored-stage locking, removal of an eight-hour day from 48 to 40 hours, and salary clearing with changed options when switching full-time to part-time during review. Final browser submission returned an ELV receipt and score 100; reload retained the same receipt and score.

At a 390px mobile viewport, content width and client width both measured 375px on the home, schedule and success views, with no horizontal overflow. These checks used synthetic local data only and created no production applicant records.

The optional `tests/backend.integration.mjs` HTTP harness only accepts loopback targets and synthetic temporary identities. Its earlier inability to reach managed preview from executor loopback is an environment limitation, not a successful test. See [manual methodology](assessment-methodology.md) for the original interview sources. Both frameworks are operational proposals, not scientifically validated selection instruments.
