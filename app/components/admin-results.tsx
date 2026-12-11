"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, CheckCheck, ChevronLeft, ChevronRight, ClipboardList, Clock3, FileSearch, GraduationCap, Inbox, LayoutDashboard, LoaderCircle, LockKeyhole, Mail, MapPin, Phone, RefreshCw, Search, ShieldCheck, Sparkles, UserRound, Wallet, X } from "lucide-react";
import type { AdminAssessmentAccess, AdminAssessmentDetailResponse, AdminAssessmentListResponse, AdminAssessmentQuestion, AdminAssessmentSummary } from "../../lib/admin-assessment-types";
import type { AssessmentScore, AssessmentStageId } from "../../lib/assessment-types";
import type { NotificationStatusResponse } from "../../lib/assessment-notification-types";
import regions from "../../lib/assessment-data/regions.json";
import { phoneCountryFlag, phoneCountryLabel } from "../../lib/phone";
import { ClientRequestError as RequestError, requestJson } from "../../lib/client-request";
import "./admin-results.css";

const stages: { id: AssessmentStageId; title: string; icon: typeof Inbox }[] = [
  { id: "company", title: "الشركة ومنتجاتها", icon: GraduationCap },
  { id: "profile", title: "الدراسة والخبرة", icon: UserRound },
  { id: "field", title: "المواقف الميدانية", icon: ClipboardList },
  { id: "schedule", title: "الدوام والتفرغ", icon: Clock3 },
  { id: "final", title: "البدء والراتب", icon: Wallet },
];
const number = (value: number) => new Intl.NumberFormat("ar-u-nu-arab", { maximumFractionDigits: 2 }).format(value);
const regionName = (id: string) => regions.sectors.find(region => region.id === id)?.name || "غير محدد";
const dateLabel = (value: string | null) => value ? new Intl.DateTimeFormat("ar-u-nu-arab", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "—";

async function read<T>(path: string, signal?: AbortSignal, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  return requestJson<T>(path, { ...init, credentials: "same-origin", cache: "no-store", signal }, timeoutMs);
}

function Score({ score, compact = false }: { score: AssessmentScore | null; compact?: boolean }) {
  return <div className={`ar-score ${compact ? "ar-score-compact" : ""}`}>
    <span>نتيجة المهارات</span>
    <div><strong>{score ? number(score.total) : "—"}</strong><small> / ١٠٠</small></div>
    {!compact && <p>نتيجة استرشادية؛ القرار بعد المراجعة البشرية.</p>}
  </div>;
}

function ContactInformation({ application }: { application: Pick<AdminAssessmentSummary, "fullName" | "phone" | "phoneCountry" | "email"> }) {
  return <div className="ar-contact">
    {application.phone ? <div className="ar-contact-phone">
      {application.phoneCountry && <span className="ar-contact-flag" role="img" aria-label={phoneCountryLabel(application.phoneCountry)} title={phoneCountryLabel(application.phoneCountry)}>{phoneCountryFlag(application.phoneCountry)}</span>}
      <bdi>{application.phone}</bdi>
      <a className="ar-contact-call" href={`tel:${application.phone}`} aria-label={`اتصال بالمرشح ${application.fullName}`}><Phone size={15} />اتصال</a>
    </div> : <p className="ar-contact-missing"><Phone size={15} />لم يُسجل رقم هاتف</p>}
    {application.email && <p className="ar-contact-email"><Mail size={14} /><bdi>{application.email}</bdi></p>}
  </div>;
}

function NotificationPanel({ status, error, busy, message, onRetry, onRefresh }: {
  status: NotificationStatusResponse | null; error: string; busy: boolean; message: string;
  onRetry: () => void; onRefresh: () => void;
}) {
  if (!status && !error) return null;
  return <section className={`ar-mail-panel ${status?.configured ? "ready" : "setup"}`} aria-label="إشعارات البريد">
    <Mail size={23} />
    <div className="ar-mail-copy"><h2>{status?.configured ? "إشعارات الطلبات عبر البريد" : "إشعارات البريد تنتظر التفعيل"}</h2>
      {error ? <p role="alert">{error}</p> : status && <>
        <p>{status.configured ? "تُرسل إشعارات الطلبات الجديدة إلى" : "المستلم المحدد"}{status.recipient ? <>: <bdi>{status.recipient}</bdi></> : ": لم يُحدَّد بعد"}</p>
        {!status.configured && <p>يلزم إكمال إعداد خدمة البريد وعنوان المرسِل. تظل طلبات المرشحين محفوظة، وتُحفظ إشعارات الطلبات الجديدة لحين تفعيل الإرسال.</p>}
        {(status.counts.pending + status.counts.failed > 0) && <p>إشعارات بانتظار الإرسال أو إعادة المحاولة: <strong>{number(status.counts.pending + status.counts.failed)}</strong>.</p>}
        {status.counts.accepted > 0 && <p>قبلت خدمة البريد إرسال <strong>{number(status.counts.accepted)}</strong> إشعارًا. يمكن متابعة وصولها من صندوق البريد.</p>}
        {status.counts.needsReview > 0 && <p>هناك <strong>{number(status.counts.needsReview)}</strong> إشعارات تحتاج التحقق من حالتها لدى خدمة البريد قبل تكرار إرسالها.</p>}
      </>}
      {message && <p className="ar-mail-result" role="status">{message}</p>}
    </div>
    {error ? <button className="ar-button secondary" onClick={onRefresh}><RefreshCw size={16} />تحديث الحالة</button> : status?.configured && status.canRetry ? <button className="ar-button secondary" onClick={onRetry} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : ""} />{busy ? "جارٍ الإرسال…" : "إعادة محاولة الإشعارات المعلقة"}</button> : null}
  </section>;
}

function Question({ question, index }: { question: AdminAssessmentQuestion; index: number }) {
  return <article className="ar-question">
    <div className="ar-question-heading"><span className="ar-question-number">{number(index)}</span><h3>{question.title}</h3>
      {question.grading && <span className={`ar-answer-status ${question.grading.isCorrect ? "correct" : "review"}`}>{question.grading.isCorrect ? <Check size={15} /> : <FileSearch size={15} />}{question.grading.isCorrect ? "إجابة صحيحة" : "تحتاج مراجعة"}</span>}
    </div>
    <div className="ar-selected-answers"><span className="ar-small-label">إجابة المتقدم</span>
      {question.selectedLabels.length ? <ul>{question.selectedLabels.map((label, i) => <li key={i}><Check size={16} /><span>{label}</span></li>)}</ul> : <p className="ar-no-answer">لا توجد إجابة مسجلة لهذا السؤال.</p>}
    </div>
    {question.grading && !question.grading.isCorrect && <div className="ar-correct-answer"><strong>الإجابة المرجعية للمراجعة</strong><ul>{question.grading.correctLabels.map((label, i) => <li key={i}>{label}</li>)}</ul></div>}
    {question.options.length > 0 && question.type !== "availability" && <details className="ar-all-options"><summary>عرض جميع خيارات السؤال</summary><ul>{question.options.map(option => <li key={option.id} className={option.selected ? "selected" : ""}><span className="ar-option-marker">{option.selected ? <Check size={12} /> : null}</span>{option.label}{option.selected && <small>اختارها المتقدم</small>}</li>)}</ul></details>}
  </article>;
}

function ApplicationDetail({ detail, onBack }: { detail: AdminAssessmentDetailResponse; onBack: () => void }) {
  const [stage, setStage] = useState<AssessmentStageId>("company");
  const application = detail.application;
  const answers = (id: string) => detail.contentMatchesCurrent ? detail.questions.find(question => question.id === id)?.selectedLabels.join("، ") || "غير محدد" : "يحتاج الرجوع إلى نسخة الأسئلة الأصلية";
  const currentStage = stages.find(item => item.id === stage)!;
  const stageQuestions = detail.questions.filter(question => question.stage === stage);
  const state = application.stages[stage];
  return <>
    <button className="ar-text-button ar-back" onClick={onBack}><ArrowRight size={18} />جميع طلبات التقديم</button>
    <section className="ar-detail-heading">
      <div className="ar-person"><div className="ar-avatar">{application.fullName.trim().slice(0, 1) || <UserRound size={25} />}</div><div><span className="ar-eyebrow">ملف طلب الانضمام</span><h1>{application.fullName}</h1><ContactInformation application={application} /></div></div>
      <div className="ar-submitted"><span><CheckCheck size={17} />طلب مُرسل</span><time dateTime={application.submittedAt || undefined}>{dateLabel(application.submittedAt)}</time><small>وفق توقيت جهازك</small></div>
    </section>
    <div className="ar-reference"><span>رقم الطلب</span><bdi>{application.confirmation}</bdi></div>
    <section className="ar-detail-overview">
      <div className="ar-score-panel"><Score score={application.score} />{application.score && <div className="ar-score-breakdown">{([{ id: "company", title: "معرفة الشركة" }, { id: "field", title: "المواقف الميدانية" }] as const).map(item => {
        const score = application.score![item.id];
        return <div key={item.id}><div><span>{item.title}</span><bdi><strong>{number(score.points)}</strong> / {number(score.weight)}</bdi></div><div className="ar-score-track" role="meter" aria-label={item.title} aria-valuenow={score.points} aria-valuemin={0} aria-valuemax={score.weight}><i style={{ width: `${score.points / score.weight * 100}%` }} /></div><small>{number(score.correct)} إجابات صحيحة من {number(score.total)}</small></div>;
      })}</div>}</div>
      <div className="ar-facts"><h2>ملخص التفضيلات</h2><dl>
        <div><dt><MapPin size={17} />القطاع الأساسي</dt><dd>{regionName(application.primaryRegion)}</dd></div>
        <div><dt><MapPin size={17} />القطاعات البديلة</dt><dd>{application.alternativeRegions.length ? application.alternativeRegions.map(regionName).join("، ") : "لم يحدد قطاعات بديلة"}</dd></div>
        <div><dt><Clock3 size={17} />نمط الدوام</dt><dd>{answers("q45")}</dd></div>
        <div><dt><CalendarDays size={17} />التفرغ الأسبوعي</dt><dd>{number(application.weeklyHours)} ساعة بحسب الفترات المختارة</dd></div>
        <div><dt><Wallet size={17} />الراتب المتوقع</dt><dd>{answers("q57")}</dd></div>
        <div><dt><ArrowLeft size={17} />موعد البدء</dt><dd>{answers("q55")}</dd></div>
      </dl></div>
    </section>
    <div className="ar-review-notice"><ShieldCheck size={20} /><p>الدرجة المعروضة هي الدرجة المحفوظة عند الإرسال. بيانات الدراسة والعمر والدوام والراتب لا تدخل في نتيجة المهارات.</p></div>
    {detail.contentMatchesCurrent ? <section className="ar-answers-section">
      <div className="ar-section-heading"><div><span className="ar-eyebrow">التفاصيل الكاملة</span><h2>إجابات المراحل الخمس</h2></div><span>{number(detail.questions.length)} سؤالًا</span></div>
      <div className="ar-stage-tabs" role="tablist" aria-label="مراحل الطلب">{stages.map(item => <button key={item.id} id={`ar-tab-${item.id}`} role="tab" aria-selected={stage === item.id} aria-controls={`ar-panel-${item.id}`} className={stage === item.id ? "active" : ""} onClick={() => setStage(item.id)}><item.icon size={18} /><span>{item.title}</span><b>{number(detail.questions.filter(q => q.stage === item.id).length)}</b></button>)}</div>
      <div role="tabpanel" id={`ar-panel-${stage}`} aria-labelledby={`ar-tab-${stage}`} className="ar-stage-panel">
        <div className="ar-stage-heading"><h2>{currentStage.title}</h2><span>{state?.expired ? "انتهى وقت المرحلة" : "مرحلة مكتملة"}{state?.completedAt ? ` · ${dateLabel(state.completedAt)}` : ""}</span></div>
        {stageQuestions.map(question => <Question key={question.id} question={question} index={Number(question.id.replace("q", ""))} />)}
      </div>
    </section> : <section className="ar-legacy"><h2>طلب من نسخة سابقة للنموذج</h2><p>حُفظت الدرجة الأصلية والإجابات أدناه. لا تتوفر نصوص تلك النسخة لعرض تصحيح موثوق.</p><pre dir="ltr">{JSON.stringify(application.answers, null, 2)}</pre></section>}
    <button className="ar-button secondary ar-bottom-back" onClick={onBack}><ArrowRight size={17} />العودة إلى الطلبات</button>
  </>;
}

function ApplicationCard({ application, onOpen }: { application: AdminAssessmentSummary; onOpen: () => void }) {
  return <article className="ar-application-card">
    <div className="ar-card-top"><span className="ar-submitted-pill"><CheckCheck size={15} />طلب مُرسل</span><span className="ar-card-date">{application.submittedAt ? new Intl.DateTimeFormat("ar-u-nu-arab", { dateStyle: "medium" }).format(new Date(application.submittedAt)) : "—"}</span></div>
    <div className="ar-card-person"><div className="ar-avatar small">{application.fullName.trim().slice(0, 1) || <UserRound size={22} />}</div><div><h2>{application.fullName}</h2></div></div>
    <ContactInformation application={application} />
    <div className="ar-card-facts"><p><MapPin size={17} />{regionName(application.primaryRegion)}</p><p><Clock3 size={17} /><span>{application.workModeLabel || "تفاصيل الدوام داخل الطلب"}<small>{number(application.weeklyHours)} ساعة متاحة أسبوعيًا</small></span></p></div>
    <div className="ar-card-score"><Score score={application.score} compact /><span>للمراجعة البشرية</span></div>
    <div className="ar-card-footer"><button onClick={onOpen}>فتح الطلب والإجابات<ArrowLeft size={18} /></button><FileSearch size={19} /></div>
  </article>;
}

export default function AdminResults() {
  const [access, setAccess] = useState<AdminAssessmentAccess | null>(null);
  const [accessError, setAccessError] = useState("");
  const [accessNeedsSignIn, setAccessNeedsSignIn] = useState(false);
  const [accessCheck, setAccessCheck] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("");
  const [minScore, setMinScore] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [list, setList] = useState<AdminAssessmentListResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminAssessmentDetailResponse | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [notifications, setNotifications] = useState<NotificationStatusResponse | null>(null);
  const [notificationError, setNotificationError] = useState("");
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("");
  const accessDenied = useRef(false);

  const handleAccessFailure = useCallback((error: unknown) => {
    if (!(error instanceof RequestError) || ![401, 403].includes(error.status)) return false;
    accessDenied.current = true;
    const needsSignIn = error.status === 401;
    setAccess(null);
    setAccessNeedsSignIn(needsSignIn);
    setAccessError(needsSignIn ? "انتهت جلسة الدخول. سجّل الدخول بحساب الإدارة للمتابعة." : "حسابك لا يملك صلاحية الاطلاع على بيانات المرشحين.");
    setList(null); setDetail(null); setNotifications(null);
    setError(""); setDetailError(""); setNotificationError(""); setNotificationMessage("");
    setBusy(false); setDetailBusy(false); setNotificationBusy(false);
    return true;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    accessDenied.current = false;
    setAccessError("");
    setAccess(null);
    setAccessNeedsSignIn(false);
    read<AdminAssessmentAccess>("/api/admin/access", controller.signal).then(setAccess).catch(error => {
      if (!controller.signal.aborted) {
        if (!handleAccessFailure(error)) setAccessError(error.message);
      }
    });
    return () => controller.abort();
  }, [accessCheck, handleAccessFailure]);

  useEffect(() => {
    const sync = () => setSelectedId(new URLSearchParams(window.location.search).get("application"));
    sync(); window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    if (!access?.canReview) return;
    const controller = new AbortController();
    const parameters = new URLSearchParams({ page: String(page), pageSize: "12" });
    if (query) parameters.set("q", query);
    if (region) parameters.set("region", region);
    if (minScore) parameters.set("minScore", minScore);
    setBusy(true); setError("");
    read<AdminAssessmentListResponse>(`/api/admin/assessments?${parameters}`, controller.signal).then(result => {
      if (!accessDenied.current && !controller.signal.aborted) setList(result);
    }).catch(error => {
      if (!controller.signal.aborted && !handleAccessFailure(error)) { setList(null); setError(error.message); }
    }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [access?.canReview, page, query, region, minScore, reload, handleAccessFailure]);

  useEffect(() => {
    if (!access?.canReview) return;
    const controller = new AbortController();
    setNotificationError("");
    read<NotificationStatusResponse>("/api/admin/notifications", controller.signal).then(result => {
      if (!accessDenied.current && !controller.signal.aborted) setNotifications(result);
    }).catch(error => {
      if (!controller.signal.aborted && !handleAccessFailure(error)) { setNotifications(null); setNotificationError(error.message); }
    });
    return () => controller.abort();
  }, [access?.canReview, reload, handleAccessFailure]);

  useEffect(() => {
    if (!access?.canReview || !selectedId) { setDetail(null); return; }
    const controller = new AbortController();
    setDetail(null); setDetailBusy(true); setDetailError("");
    read<AdminAssessmentDetailResponse>(`/api/admin/assessments/${encodeURIComponent(selectedId)}`, controller.signal).then(result => {
      if (!accessDenied.current && !controller.signal.aborted) setDetail(result);
    }).catch(error => {
      if (!controller.signal.aborted && !handleAccessFailure(error)) setDetailError(error.message);
    }).finally(() => { if (!controller.signal.aborted) setDetailBusy(false); });
    return () => controller.abort();
  }, [access?.canReview, selectedId, reload, handleAccessFailure]);

  function openApplication(id: string | null) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("application", id); else url.searchParams.delete("application");
    window.history.pushState(null, "", url); setSelectedId(id);
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  function submitSearch(event: FormEvent) { event.preventDefault(); setPage(1); setQuery(search.trim()); }
  function clearFilters() { setSearch(""); setQuery(""); setRegion(""); setMinScore(""); setPage(1); }
  async function retryNotifications() {
    if (notificationBusy || !notifications?.canRetry || !access?.canReview || accessDenied.current) return;
    setNotificationBusy(true); setNotificationMessage("");
    try {
      // Allow the explicit batch of four notifications time to finish.
      const result = await read<NotificationStatusResponse & { processed: number; accepted: number; failed: number; needsReview: number }>("/api/admin/notifications", undefined, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }, 30_000);
      if (accessDenied.current) return;
      setNotifications(result);
      setNotificationMessage(result.processed ? `تمت معالجة ${number(result.processed)} إشعارات. قبلت خدمة البريد ${number(result.accepted)} منها للإرسال.` : "لا توجد إشعارات جاهزة لإعادة المحاولة الآن.");
    } catch (error) { if (!handleAccessFailure(error)) setNotificationMessage(error instanceof Error ? error.message : "تعذرت المحاولة. حدّث الحالة قبل المحاولة مجددًا."); }
    finally { setNotificationBusy(false); }
  }
  const filtered = Boolean(query || region || minScore);

  return <div className="ar-app">
    <a href="#ar-main" className="skip-link">انتقل إلى المحتوى</a>
    <header className="ar-header"><div className="ar-header-inner"><a href="/" className="ar-brand" aria-label="الفورانس — نموذج التقديم"><img src="/favicon.svg" width={37} height={37} alt="" /><div><strong>الفورانس</strong><small>ELVORANCE</small></div></a><nav aria-label="التنقل">{access?.canReview && <><a href="/workspace"><LayoutDashboard size={17} /><span>مساحة التوظيف</span></a><span className="ar-header-divider" /></>}<a href="/"><ArrowLeft size={17} /><span>نموذج التقديم</span></a></nav></div></header>
    <main id="ar-main" className="ar-main">
      {!access?.canReview ? <section className="ar-access-state"><div className="ar-state-icon">{!access && !accessError ? <LoaderCircle size={29} className="spin" /> : <LockKeyhole size={29} />}</div><span className="ar-eyebrow">مساحة الإدارة</span><h1>{!access && !accessError ? "نتحقق من صلاحية الدخول" : "طلبات التقديم محمية"}</h1><p>{accessError || (access ? "يمكن لمسؤولي المراجعة المخوّلين فقط الاطلاع على بيانات المتقدمين. استخدم الحساب الذي أُضيف إلى صلاحيات الإدارة." : "سيظهر سجل الطلبات بعد التحقق من حسابك.")}</p>{accessNeedsSignIn ? <a className="ar-button primary" href={"/signin-with-chatgpt?return_to=" + encodeURIComponent(selectedId ? "/admin?application=" + encodeURIComponent(selectedId) : "/admin")} target="_top">تسجيل الدخول عبر ChatGPT</a> : accessError && <button className="ar-button secondary" onClick={() => setAccessCheck(value => value + 1)}><RefreshCw size={17} />إعادة المحاولة</button>}<a href="/" className="ar-text-button">العودة إلى نموذج التقديم<ArrowLeft size={17} /></a></section> : <>
        <div className="ar-context-bar"><span><ShieldCheck size={17} />لوحة مراجعة الطلبات</span><span>{access.reviewer?.name}</span></div>
        {!selectedId && <NotificationPanel status={notifications} error={notificationError} busy={notificationBusy} message={notificationMessage} onRetry={retryNotifications} onRefresh={() => setReload(value => value + 1)} />}
        {selectedId ? <>{detailBusy ? <div className="ar-loading" role="status"><LoaderCircle className="spin" size={27} />جارٍ تحميل الطلب والإجابات…</div> : detailError ? <section className="ar-error" role="alert"><FileSearch size={29} /><h2>تعذر فتح الطلب</h2><p>{detailError}</p><div><button className="ar-button secondary" onClick={() => openApplication(null)}>جميع الطلبات</button><button className="ar-button primary" onClick={() => setReload(value => value + 1)}>إعادة المحاولة</button></div></section> : detail ? <ApplicationDetail key={detail.application.id} detail={detail} onBack={() => openApplication(null)} /> : null}</> : <>
          <section className="ar-hero"><div><span className="ar-hero-kicker"><span />الفورانس · فريق حلب</span><h1>كل طلب،<br /><em>بدايته هنا.</em></h1><p>راجع من تقدموا إلى فريقك، وتعرّف إلى خبراتهم<br className="ar-desktop-break" /> وإجاباتهم وتفضيلات العمل في مكان واحد.</p></div><div className="ar-hero-summary"><div className="ar-hero-icon"><Inbox size={32} /></div><strong>{list ? number(list.pagination.total) : "—"}</strong><span>{filtered ? "طلب يطابق البحث" : "طلب مُرسل للمراجعة"}</span><small><CheckCheck size={15} />الطلبات المكتملة المحفوظة</small></div></section>
          <section className="ar-inbox"><div className="ar-section-heading"><div><span className="ar-eyebrow">صندوق الطلبات</span><h2>طلبات التقديم</h2></div><button className="ar-button secondary" onClick={() => setReload(value => value + 1)} disabled={busy}><RefreshCw size={16} className={busy ? "spin" : ""} />تحديث</button></div>
            <form className="ar-filters" onSubmit={submitSearch}><label className="ar-search"><Search size={20} /><span className="sr-only">البحث بالاسم أو رقم الهاتف أو البريد أو رقم الطلب</span><input value={search} maxLength={160} onChange={event => setSearch(event.target.value)} placeholder="الاسم، الهاتف، البريد أو رقم الطلب…" /><button type="submit">بحث</button></label><label className="ar-select"><span>القطاع الأساسي</span><select value={region} onChange={event => { setRegion(event.target.value); setPage(1); }}><option value="">جميع قطاعات حلب</option>{regions.sectors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="ar-select"><span>نتيجة المهارات</span><select value={minScore} onChange={event => { setMinScore(event.target.value); setPage(1); }}><option value="">جميع النتائج</option><option value="50">٥٠ فأكثر</option><option value="65">٦٥ فأكثر</option><option value="80">٨٠ فأكثر</option></select></label></form>
            <div className="ar-list-caption"><span>{busy ? "جارٍ تحميل الطلبات…" : list ? `${number(list.pagination.total)} طلب${filtered ? " مطابق" : " مُرسل"}` : ""}<span className="ar-caption-divider">·</span>الأحدث أولًا</span>{filtered && <button className="ar-text-button" onClick={clearFilters}><X size={14} />مسح التصفية</button>}</div>
            {error ? <div className="ar-error" role="alert"><p>{error}</p><button className="ar-button secondary" onClick={() => setReload(value => value + 1)}>إعادة المحاولة</button></div> : busy ? <div className="ar-loading" role="status"><LoaderCircle className="spin" size={27} />جارٍ تحميل الطلبات…</div> : list?.assessments.length ? <div className="ar-cards">{list.assessments.map(application => <ApplicationCard key={application.id} application={application} onOpen={() => openApplication(application.id)} />)}</div> : <div className="ar-empty"><div className="ar-state-icon">{filtered ? <FileSearch size={30} /> : <Inbox size={30} />}</div><h3>{filtered ? "لا توجد طلبات تطابق البحث" : "طلبات فريقك القادم ستظهر هنا"}</h3><p>{filtered ? "جرّب اسمًا أو رقم هاتف أو رقم طلب مختلفًا، أو امسح التصفية." : "يظهر الطلب هنا بعد أن يُكمل المتقدم المراحل ويضغط إرسال الطلب."}</p>{filtered && <button className="ar-button secondary" onClick={clearFilters}>عرض جميع الطلبات</button>}</div>}
            {list && list.pagination.totalPages > 1 && <nav className="ar-pagination" aria-label="صفحات الطلبات"><button className="ar-button secondary" disabled={page <= 1 || busy} onClick={() => setPage(value => value - 1)}><ChevronRight size={16} />السابق</button><span>صفحة {number(page)} من {number(list.pagination.totalPages)}</span><button className="ar-button secondary" disabled={page >= list.pagination.totalPages || busy} onClick={() => setPage(value => value + 1)}>التالي<ChevronLeft size={16} /></button></nav>}
          </section>
          <div className="ar-review-notice"><Sparkles size={20} /><p>تساعدك النتائج على فهم المهارات. افتح الطلب للاطلاع على الإجابات الكاملة قبل اتخاذ قرار التوظيف.</p></div>
        </>}
      </>}
    </main>
    <footer className="ar-footer"><span>الفورانس · حلب، سورية</span><span><LockKeyhole size={14} />بيانات الطلبات متاحة للإدارة المخوّلة</span></footer>
  </div>;
}
