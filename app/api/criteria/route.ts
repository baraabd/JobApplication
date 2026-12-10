import { requireReviewer } from "@/lib/reviewer-auth";
import { auditStatement, body, endpoint, json, settings, storage } from "@/lib/server";
import { criteriaSchema } from "@/lib/validation";
export async function PUT(request: Request) {
  return endpoint(async () => {
    const user = await requireReviewer(); const input = await body(request, criteriaSchema); const previous = await settings(user.id); const now = new Date().toISOString();
    await storage().batch([
      storage().prepare("INSERT INTO criteria_settings (owner_id, criteria_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(owner_id) DO UPDATE SET criteria_json = excluded.criteria_json, updated_at = excluded.updated_at").bind(user.id, JSON.stringify(input.criteria), now),
      auditStatement(user.id, null, "criteria_updated", { before: previous.criteria, after: input.criteria }, now),
    ]);
    return json({ criteria: input.criteria, initialized: true });
  });
}
