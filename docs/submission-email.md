# Administrator email on application submission

## Intended behavior

When a candidate explicitly submits a complete application, the server commits the submitted record, its receipt and a uniquely keyed notification in one database transaction. It then registers one attempt to send a short Arabic email to the configured recruitment administrator with the request's Workers `waitUntil` context. The candidate receives the committed receipt without waiting for the email provider. Merely visiting, saving answers, opening the admin inbox or redeploying does not create a notification. Applications submitted before this feature are not backfilled.

The email contains the candidate's name, application reference, submission time and a link to `/admin?application=<id>` on the configured Site origin. Answers, scores and personal-profile choices are reviewed behind the existing admin authorization boundary. The email does not grant access to the application.

## Required runtime configuration

Configure these values through the Site's runtime environment tools, then deploy a saved version to apply the new environment revision. Credentials stay on the server; do not commit them or copy them into a client configuration file.

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | Secret API key with sending access. Restrict it to the chosen verified domain where possible. |
| `RECRUITMENT_EMAIL_FROM` | An email sender on a domain verified in the same Resend account. |
| `RECRUITMENT_ADMIN_EMAIL` | The administrator's exact, explicitly authorized recipient address. |
| `RECRUITMENT_SITE_URL` | The canonical HTTPS origin of this deployed Site. |
| `RECRUITMENT_ADMIN_USER_IDS` | Existing admin authorization allowlist, independent of the email recipient. Preserve it. |

Only the recipient and Site origin were available during implementation. The provider key and sender still need configuration. No live email delivery was asserted or simulated as a production success.

The recipient's Outlook mailbox does not supply a sending identity to the website. For this adapter, create a sending API key in Resend and verify the sender's domain first. Use the provider's own secure interface and Site secret configuration for credentials. Do not put an API key into chat, source control, browser code, a URL, or a plain-text setup document.

## Failure and duplicate handling

The notification event is durable and unique per submitted application. Workers claim it before dispatch. The provider request uses a stable idempotency key and a frozen payload, so a safe retry cannot become a second, changed message.

Each provider attempt has a six-second abort timeout. The real request execution context keeps that one attempt alive after the HTTP response; no untracked fire-and-forget promise is used. Direct handler execution without a Workers context safely awaits the attempt instead. If the Worker is interrupted, the durable event and expiring claim remain available for review and safe retry.

Missing configuration keeps the notification pending. A delivery error is recorded independently of the application; the candidate keeps the original successful submission receipt. A provider acceptance response is recorded as **accepted for delivery**, not confirmed receipt in the Outlook inbox.

Retries wait at least one minute from the last attempt's start. The atomic dispatch claim, admin retry selection and retry-availability status all enforce this cooldown, including repeated candidate submission requests. A failed event remains visible in the counts during this minute; refresh the admin panel after the cooldown to check whether retry is available. The first attempt of a previously unconfigured, never-attempted event is immediately eligible once configuration is complete.

Resend retains idempotency keys for 24 hours. If an attempted send has an uncertain outcome and the safe retry window expires, the application requires manual review of the provider's delivery log rather than blindly resending. Acknowledged notifications are not sent again.

The protected admin panel reports configuration state and counts. Its explicit retry action processes up to four eligible events, at most two at a time. This limits provider waiting to two six-second rounds, plus database work. The initial post-submission task performs one attempt only. No independent cron job, scheduled retry or background polling automation is installed; do not describe `waitUntil` or the retry button as an unattended retry service.

## Admin endpoints

- `GET /api/admin/notifications`: redacted configuration status, recipient, pending/accepted/failed/manual-review counts and retry availability. It does not send mail.
- `POST /api/admin/notifications`: same-origin JSON request with an empty object; explicitly retries at most four eligible notification events. It uses the same server-side reviewer allowlist as the results inbox.

The candidate cannot supply a recipient, sender, email body or review-link origin. These endpoints do not change application answers, scores or hiring outcomes.

## Verification and activation

SQLite integration tests exercise submission and notification transactionality, rollback, repeated calls, missing configuration and provider failures. Mocked provider responses prove request behavior but do not prove live delivery.

Verification on 25 November 2026: all 26 automated tests passed, including seven notification-specific cases; TypeScript and the source whitespace check passed. Browser review confirmed that the protected admin panel displays the exact configured recipient and the incomplete-setup state. No live email was sent.

Reliability verification on 11 December 2026: all 24 tests in the assessment, admin-assessment and notification suites passed, including ten notification cases. Added coverage holds the provider response while the committed receipt returns, exercises the safe awaited fallback, fires the real abort signal at six seconds, checks the one-minute retry boundary, and verifies that cooling failures cannot block pending events in a bounded retry batch. Provider transport remains mocked; no production request or real email is sent by these tests.

After the real sender and key are configured, deploy the environment revision, check that the admin panel reports complete configuration, then verify a newly submitted application's notification in the provider log and recipient mailbox. Pending notifications can be attempted through the explicit admin retry action.

Complete configuration means the required values are present and well formed. It does not prove that the API key is authorized, the sending domain is verified, or a message reached the recipient's inbox. Those checks require the actual configured provider and delivery verification.

## Provider references

- [Resend send-email API](https://resend.com/docs/api-reference/emails/send-email)
- [Resend idempotency keys and their 24-hour lifetime](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [Resend verified sending domains](https://resend.com/docs/dashboard/domains/introduction)
- [Resend sending-only API-key permissions](https://resend.com/changelog/new-api-key-permissions)
- [Cloudflare request lifetime and `waitUntil`](https://developers.cloudflare.com/workers/runtime-apis/context/)
