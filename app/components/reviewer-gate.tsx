import { LockKeyhole } from "lucide-react";
import type { ReactNode } from "react";
import { chatGPTSignInPath } from "../chatgpt-auth";
import { requireReviewer } from "../../lib/reviewer-auth";
import { ApiError } from "../../lib/server";
import "./admin-results.css";

// The public Site audience does not grant access to recruiter tools.
export default async function ReviewerGate({ children, returnTo }: { children: ReactNode; returnTo: string }) {
  try {
    await requireReviewer();
  } catch (error) {
    if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error;
    const needsSignIn = error.status === 401;
    return <div className="ar-app">
      <header className="ar-header"><div className="ar-header-inner"><a href="/" className="ar-brand"><img src="/favicon.svg" width={37} height={37} alt="" /><div><strong>الفورانس</strong><small>ELVORANCE</small></div></a></div></header>
      <main className="ar-main"><section className="ar-access-state">
        <div className="ar-state-icon"><LockKeyhole size={29} /></div>
        <span className="ar-eyebrow">مساحة الإدارة</span>
        <h1>{needsSignIn ? "سجّل الدخول إلى الإدارة" : "هذه المساحة للمراجعين المخوّلين"}</h1>
        <p>{needsSignIn ? "استخدم حساب الإدارة لعرض الطلبات ومتابعة المرشحين." : "حسابك لا يملك صلاحية الاطلاع على بيانات المرشحين أو إدارة التوظيف. يمكنك تقديم طلبك من النموذج."}</p>
        {needsSignIn && <a className="ar-button primary" href={chatGPTSignInPath(returnTo)} target="_top">تسجيل الدخول عبر ChatGPT</a>}
        <a className="ar-text-button" href="/">العودة إلى نموذج التقديم</a>
      </section></main>
    </div>;
  }
  return children;
}
