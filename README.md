# Elvorance Field Team · فريق الفورانس الميداني

An Arabic, RTL recruitment application for **الفورانس** in Aleppo, Syria. The main page provides the five-stage, 60-question application form. Submitted applications are available to explicitly authorized reviewers at `/admin`. The existing manual recruiter workspace remains available at `/workspace`.

## Current development policy — 12 December 2026

التطوير والتجارب الحالية محلية. يُستخدم GitHub لحفظ المصدر وتشغيل الاختبارات وفحص الأنواع والبناء وفحص المكتبات فقط. النشر إلى Vercel وRailway مؤجل إلى مرحلة الاختبار المستضاف بطلب صريح؛ لا تؤدي تغييرات المصدر أو نجاح الفحوص إلى نشر إصدار. يعطّل [vercel.json](vercel.json) النشر التلقائي من Git لجميع الفروع. راجع [إعدادات العمل المحلي وحدود النشر](docs/github-setup.md#سياسة-العمل-الحالية--12-ديسمبر-2026).

الرابط ومعلومات الإنتاج أدناه تخص آخر نسخة Sites منشورة، رقم 7. يستمر التطوير المحلي بصورة مستقلة عنها.

**نطاق آخر نسخة منشورة:** تتيح الصفحة العامة للمرشحين الاطلاع على الوظيفة والدليل، ثم تسجيل الدخول عبر ChatGPT لحفظ الطلب واستكماله وإرساله. رقم الهاتف مطلوب والبريد للتواصل اختياري. صفحة «طلبات التقديم» ومساحة التوظيف اليدوية متاحتان فقط للمراجعين المصرّح لهم على الخادم. إتاحة الموقع للجميع لا تمنح صلاحيات الإدارة. إشعارات البريد محفوظة في قائمة انتظار إلى حين إكمال إعداد خدمة الإرسال. راجع [تقرير جاهزية الإنتاج](docs/production-readiness.md) و[دليل التشغيل والاستعادة](docs/operations.md).

## GitHub source repository

This repository contains the complete source snapshot of the Elvorance recruitment Site, including the phone-first application form, protected admin inbox, database migrations, automated tests, bundled fonts and the introductory film.

- Source Site commit: `3e4f29701cea20a64c18267744e2d980ff62c7e0`.
- Existing production Site: https://elvorance-field-team.bara-abdullatif.chatgpt.site
- GitHub repository: https://github.com/baraabd/JobApplication
- Setup and deployment boundaries: [GitHub setup notes](docs/github-setup.md).

The repository contains no applicant database, runtime service credentials or live administrator allowlist. The admin email fixture uses a reserved test address. The existing destination LICENSE and bundled third-party notices are retained.

This GitHub repository is public. The server-side assessment answer key is included because it is required to build and test this version; it is readable in the repository even though it is excluded from the deployed applicant browser bundle.

## Routes and behavior

| Route | Purpose |
| --- | --- |
| `/` and `/apply` | Introduction, film, service catalog, Aleppo sectors, five-stage questionnaire, review and submission. |
| `/admin` | Protected inbox of submitted applications, with search, filters and full answer/score details. |
| `/workspace` | Reviewer-only manual candidate dashboard, comparison, notes, interview planning and CSV export. |

### Applicant form

The stages contain 10 company/product questions, 18 profile questions, 16 field scenarios, 10 availability questions and six start/pay questions. All questionnaire answers use choices; availability uses selectable days and time slots. The signed-in account supplies the applicant name. Separate contact fields require a phone number and make email optional; a new application never copies the sign-in email into its contact email.

- The five-minute narrated film introduces field work. The service catalog explains proposed packages and their scope without guaranteed search rankings or unsupported Google promises.
- Eighteen operational Aleppo sectors support one primary sector and up to two distinct alternatives. Annex areas require operational approval; these groupings are not official geographic boundaries.
- Company knowledge has a six-minute timer; field scenarios have a sixteen-minute timer. Other stages are untimed. Approximately 45 minutes is the overall planning estimate, including film and review.
- Consented drafts, answers, selected sectors, versions and stage timestamps persist in Cloudflare D1. Reload resumes saved progress. Timers use server deadlines and do not restart with a refresh or another tab.
- Completed or expired scored stages lock their answers. Profile, schedule and final-stage answers remain editable until submission. The server rejects invalid choices and stale writes.
- The schedule displays weekly availability. Removing a day removes its time slots. Changing to a different salary category clears the prior salary answer so its monetary meaning cannot change silently.
- The server scores company knowledge at 30% and field scenarios at 70%, with exact-set matching for multiple selections. Age, education, pay expectations and availability do not affect the score. Age disclosure includes “أفضل عدم الإجابة”.
- Submission requires an explicit confirmation choice and returns a saved receipt. A retry returns the same receipt. Results support human review and do not automatically hire or reject anyone.

Applicant records are separate from manual candidate records. Submitting makes the application available in the authorized admin inbox; it does not duplicate the record into the manual workspace.

### Submitted application review

Authorized reviewers see the **طلبات التقديم** link in the applicant header and a link to the submitted application on its receipt page. The manual workspace also links to **طلبات النموذج**. `/admin` lists submitted applications and supports search by name, phone, optional email or receipt, plus sector and minimum-score filters. The primary contact is the phone, with a manual `tel:` call link. Opening an application shows its saved score, selected choices, weekly availability, salary expectation and start preference. Question-level scoring feedback is returned only by the protected admin detail endpoint. Drafts are not included. The application review is read-only and does not make hiring decisions. A separate email-status panel reports configuration and queued notifications; authorized reviewers can explicitly retry pending email notifications.

Set the secret runtime variable `RECRUITMENT_ADMIN_USER_IDS` to a comma-separated list of exact, stable **Site-scoped authenticated user IDs**. Native account IDs and email addresses are not substitutes. This server allowlist is separate from Site audience permissions. Production fails closed when it is absent; no first-user bootstrap or email heuristic grants administration. Local development permits only the explicit `local-reviewer` identity as its fallback. Deploy a new version after changing runtime configuration. Do not commit user IDs, credentials or secret values to the repository.

### Phone contact

The contact panel appears before the questionnaire and can be edited again during final draft review. A country selector shows its flag and calling code; international pasted numbers select their country automatically. Cloudflare edge country metadata supplies a suggested country when available, with Syria (+963) as the fallback; candidates can change it. Both browser and server normalize valid phone numbers to E.164, including Arabic digits. Phone numbers are format-checked, not ownership-verified. No SMS or OTP is sent. Historical submitted applications are retained with an explicit missing-phone label. See [contact behavior and verification](docs/phone-contact.md).

### Administrator submission email

A newly submitted application creates one durable notification event in the same D1 transaction as its receipt. The Worker registers one bounded delivery attempt after saving, so the receipt does not wait for the email provider. Provider failure does not undo a saved submission. Repeated submissions reuse the existing event and enforce a one-minute retry cooldown. Explicit admin retries process at most four eligible events, two at a time; no periodic retry scheduler is installed. Older submitted applications are not backfilled.

Delivery uses the Resend HTTP API and requires runtime configuration. The admin panel shows when setup is incomplete; missing configuration never means an email was sent. See [email setup and operational behavior](docs/submission-email.md).

### Preserved recruiter workspace

Recruiters can add, edit and delete their own candidates, record answers to the original 15 interview questions, and manually rate five competencies. Search, filters, comparison, shortlists, notes, internal interviews, ICS downloads and CSV export remain available. Real records are separate from clearly marked demonstration data. These actions send no message or invitation.

Manual competency ratings and the new multiple-choice score are separate systems. The manual dashboard requires completed ratings and a documented reason for selection, and a reason for rejection. See the [manual assessment methodology](docs/assessment-methodology.md) and [backend documentation](docs/backend.md).

## Architecture and access

React/TypeScript, Vinext and a Cloudflare Worker serve the application. `.openai/hosting.json` declares the `DB` D1 binding. The [schema](db/schema.ts) and immutable `drizzle/` migrations define storage. Migration `0001_glamorous_khan.sql` adds the assessment table without replacing candidate records.

Hosted identity comes from Sites/ChatGPT sign-in. API queries use the authenticated user's stable ID. Updates use optimistic `version` checks; mutations validate their origin, body size and allowed inputs. The server-only [assessment handler](lib/assessment-server.ts) owns deadlines, transitions, scoring and submission. Public question content contains no answer key.

The public release allows anyone with the URL to view the introduction and guide. Saving or submitting an application requires a ChatGPT account; anonymous visitors get an explicit top-level sign-in link and return to their saved progress. The configured admin allowlist protects both submitted-application review and every manual recruiter endpoint. A reviewer-membership management interface, CV uploads, anonymous submission and candidate-facing outbound messages are not implemented. Administrator email requires the documented provider configuration. Hosting access, applicant record ownership and reviewer permissions remain separate controls.

## Development

Prerequisite: Node.js `>=22.13.0`; Node.js 24 is recommended and used by CI. Run development locally. See the [GitHub setup notes](docs/github-setup.md) for local database requirements. Project scripts include:

```sh
npm run install:ci
npm run dev
npm run build
npm run start
npm run db:generate
```

`dev` serves the local application on port 5173. `start` previews a built Worker using Wrangler's explicit `--local` mode; it does not publish. `db:generate` generates migrations; it does not apply them. Inspect the local database before applying pending migrations. Keep credentials and local database state out of source control.

Verification commands:

```sh
npm test
npm run typecheck
npm run audit:production
```

The [Development checks (no deployment) workflow](.github/workflows/release-checks.yml) installs locked dependencies, runs these checks and compiles the application on pull requests, pushes to `main` and manual runs. It uses Node.js 24 and read-only repository permissions, with deployment and OIDC permissions explicitly disabled. No hosting credentials or deployment steps are used. Building the production bundle verifies compilation and does not publish it. See [operations](docs/operations.md) for verification and the existing hosted version's operating procedures.

Assessment tests exercise actual API handlers against SQLite through a small D1 adapter without contacting production. The optional HTTP harness, `tests/backend.integration.mjs`, accepts only loopback targets and requires two explicitly configured synthetic reviewer IDs in the local preview. See its header for the task-specific environment variables. Its prior inability to reach the managed preview from the executor is not a passing HTTP integration result.

## Current release verification

See the [11 December 2026 readiness report](docs/production-readiness.md) for the current 44-test result, client timeout/session recovery, notification reliability and the remaining real-provider activation check. All automated notification tests use a mocked provider and do not establish live inbox delivery.

## Historical verification record — 25 November 2026

| Check | Result |
| --- | --- |
| Automated tests | Passed: 13/13; four assessment tests plus nine existing workspace tests. |
| TypeScript | Passed. |
| Official Sites build | Passed with applicant, workspace and assessment API routes. |
| Client bundle separation | Checked 25 assets; no private answer-key records, key path or server grading function found. |
| Local database | Confirmed empty before applying migrations 0000 and 0001 successfully. |
| Desktop questionnaire | Traversed and answered all 60 questions through the five stages. |
| Saved draft and timer | Reload retained answers and the existing server deadline. |
| Scored-stage locking | Completed scored-stage answers remained locked. |
| Schedule dependency | Removing an eight-hour day changed availability from 48 to 40 hours and removed its slots. |
| Salary dependency | Switching full-time to part-time cleared the salary answer and displayed part-time options. |
| Final browser submission | A synthetic local application submitted successfully with an ELV receipt and score 100; reload retained the same receipt and score. |
| Mobile applicant layout | At a 390px viewport, content and client widths both measured 375px on home, schedule and success views, with no horizontal overflow. |

The new browser checks used synthetic local data only; no production applicant records were created. Earlier manual-workspace checks, recorded on 24 November, covered candidate persistence, rating completeness, interviews, comparison, CSV, stale updates and the original mobile dashboard.

The scoring framework is an operational proposal, not a scientifically validated predictor of performance. Deployment status is reported separately by the publishing workflow.
