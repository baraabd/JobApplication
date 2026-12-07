# Administrator email on application submission

## Intended behavior

When a candidate explicitly submits a complete application, the server commits the submitted record, its receipt and a uniquely keyed notification in one database transaction. It then attempts to send a short Arabic email to the configured recruitment administrator. Merely visiting, saving answers, opening the admin inbox or redeploying does not create a notification. Applications submitted before this feature are not backfilled.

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

Missing configuration keeps the notification pending. A delivery error is recorded independently of the application; the candidate keeps the original successful submission receipt. A provider acceptance response is recorded as **accepted for delivery**, not confirmed receipt in the Outlook inbox.

Resend retains idempotency keys for 24 hours. If an attempted send has an uncertain outcome and the safe retry window expires, the application requires manual review of the provider's delivery log rather than blindly resending. Acknowledged notifications are not sent again.

The protected admin panel reports configuration state and counts. Its explicit retry action processes a bounded batch of pending or retryable notifications. No independent cron job or background polling automation is installed; do not describe the retry button as an unattended retry service.

## Admin endpoints

- `GET /api/admin/notifications`: redacted configuration status, recipient, pending/accepted/failed/manual-review counts and retry availability. It does not send mail.
- `POST /api/admin/notifications`: same-origin JSON request with an empty object; explicitly retries at most ten eligible notification events. It uses the same server-side reviewer allowlist as the results inbox.

The candidate cannot supply a recipient, sender, email body or review-link origin. These endpoints do not change application answers, scores or hiring outcomes.

## Verification and activation

SQLite integration tests exercise submission and notification transactionality, rollback, repeated calls, missing configuration and provider failures. Mocked provider responses prove request behavior but do not prove live delivery.

Verification on 25 November 2026: all 26 automated tests passed, including seven notification-specific cases; TypeScript and the source whitespace check passed. Browser review confirmed that the protected admin panel displays the exact configured recipient and the incomplete-setup state. No live email was sent.

After the real sender and key are configured, deploy the environment revision, check that the admin panel reports complete configuration, then verify a newly submitted application's notification in the provider log and recipient mailbox. Pending notifications can be attempted through the explicit admin retry action.

## Provider references

- [Resend send-email API](https://resend.com/docs/api-reference/emails/send-email)
- [Resend idempotency keys and their 24-hour lifetime](https://resend.com/docs/dashboard/emails/idempotency-keys)
- [Resend verified sending domains](https://resend.com/docs/dashboard/domains/introduction)
- [Resend sending-only API-key permissions](https://resend.com/changelog/new-api-key-permissions)
