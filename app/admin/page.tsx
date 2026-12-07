import type { Metadata } from "next";
import AdminResults from "../components/admin-results";

export const metadata: Metadata = {
  title: "طلبات التقديم | الفورانس",
  description: "مساحة الإدارة لمراجعة طلبات الانضمام إلى فريق الفورانس الميداني.",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminResults />;
}
