import { createAssessment, getAssessment, saveAssessment } from "@/lib/assessment-server";
export const dynamic = "force-dynamic";
export const GET = getAssessment;
export const POST = createAssessment;
export const PATCH = saveAssessment;
