import type { Metadata } from "next";
import AdminResults from "../components/admin-results";
import ReviewerGate from "../components/reviewer-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "طلبات التقديم | الفورانس",
  description: "مساحة الإدارة لمراجعة طلبات الانضمام إلى فريق الفورانس الميداني.",
  robots: { index: false, follow: false },
};

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ application?: string | string[] }> }) {
  const { application } = await searchParams;
  const returnTo = typeof application === "string" && /^[0-9a-f-]{36}$/i.test(application)
    ? `/admin?application=${encodeURIComponent(application)}` : "/admin";
  return <ReviewerGate returnTo={returnTo}><AdminResults /></ReviewerGate>;
}
