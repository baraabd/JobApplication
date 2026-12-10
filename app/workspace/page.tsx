import type { Metadata } from "next";
import Workspace from "../components/workspace";
import ReviewerGate from "../components/reviewer-gate";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "مساحة التوظيف | الفورانس",
  robots: { index: false, follow: false },
};

export default function RecruitmentWorkspace() {
  return <ReviewerGate returnTo="/workspace"><Workspace /></ReviewerGate>;
}
