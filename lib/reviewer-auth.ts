import { env } from "cloudflare:workers";
import { ApiError, actor, type Actor } from "./server";

// Signing in identifies a visitor; reviewer authority is an independent,
// server-side role shared by every recruitment administration endpoint.
export function mayReview(user: Actor): boolean {
  const configured = typeof env.RECRUITMENT_ADMIN_USER_IDS === "string"
    ? env.RECRUITMENT_ADMIN_USER_IDS.split(",").map(id => id.trim()).filter(Boolean)
    : [];
  if (configured.length) return configured.includes(user.id);
  // Explicitly limited to the existing local development identity. Production
  // fails closed until the owner configures exact site-scoped reviewer IDs.
  return process.env.NODE_ENV === "development" && user.id === "local-reviewer";
}

export async function requireReviewer(): Promise<Actor> {
  const user = await actor();
  if (!mayReview(user)) throw new ApiError(403, "هذه الصفحة متاحة لمسؤولي مراجعة الطلبات فقط.", "ADMIN_REQUIRED");
  return user;
}

