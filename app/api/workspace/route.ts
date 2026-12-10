import { requireReviewer } from "@/lib/reviewer-auth";
import { endpoint, json, workspace } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() { return endpoint(async () => json(await workspace(await requireReviewer()))); }
