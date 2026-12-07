import { endpoint, json, storage } from "@/lib/server";
export const dynamic = "force-dynamic";
export async function GET() { return endpoint(async () => { await storage().prepare("SELECT 1 AS ok").first(); return json({ ok: true, database: "connected" }); }); }
