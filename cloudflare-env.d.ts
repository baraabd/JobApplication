declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    RECRUITMENT_ADMIN_USER_IDS?: string;
    RESEND_API_KEY?: string;
    RECRUITMENT_EMAIL_FROM?: string;
    RECRUITMENT_ADMIN_EMAIL?: string;
    RECRUITMENT_SITE_URL?: string;
  }
}
