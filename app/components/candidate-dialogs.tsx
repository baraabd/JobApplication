"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CalendarDays, Check, CheckCircle2, ClipboardList, Download, FileText, LoaderCircle, Mail, MapPin, MessageSquare, PencilLine, Phone, Save, ShieldCheck, Trash2, User, X } from "lucide-react";
import { QUESTIONS, RATING_RUBRIC, STATUS_LABELS, calculateScore, type Candidate, type Criterion } from "@/lib/domain";
import "./candidate-dialogs.css";

type ModalProps = { title: string; subtitle?: string; children: ReactNode; onClose: () => void; busy?: boolean; wide?: boolean };

function Modal({ title, subtitle, children, onClose, busy = false, wide = false }: ModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const container = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusable = () => Array.from(container.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]') ?? []).filter((element) => element.offsetParent !== null);
    const initial = container.current?.querySelector<HTMLElement>("[data-initial-focus]") ?? focusable()[0];
    initial?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busyRef.current) { event.preventDefault(); closeRef.current(); }
      if (event.key !== "Tab") return;
      const controls = focusable();
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) { event.preventDefault(); container.current?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !container.current?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", handleKey);
    return () => { document.body.style.overflow = oldOverflow; document.removeEventListener("keydown", handleKey); previous?.focus(); };
  }, []);
  return <div className={`cd-overlay${wide ? " cd-sheet-overlay" : ""}`} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={container} className={`cd-dialog${wide ? " cd-sheet" : ""}`} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subtitle ? descriptionId : undefined} tabIndex={-1} dir="rtl">
      <header className="cd-dialog-header"><div><h2 id={titleId}>{title}</h2>{subtitle && <p id={descriptionId}>{subtitle}</p>}</div><button className="icon-button cd-close" type="button" onClick={onClose} disabled={busy} aria-label="إغلاق النافذة"><X size={21} /></button></header>
      {children}
    </div>
  </div>;
}

async function request<T>(url: string, method: string, body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
  const response = await fetch(url, { method, credentials: "same-origin", headers: { "Content-Type": "application/json", ...extraHeaders }, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await response.json().catch(() => ({})) as T & { error?: string; code?: string };
  if (!response.ok) {
    if (response.status === 409 && payload.code === "VERSION_CONFLICT") throw new Error("تم تعديل الملف في جلسة أخرى. انسخ تعديلاتك غير المحفوظة قبل الإغلاق، ثم أعد فتح الملف لتحميل أحدث نسخة وإعادة تطبيق التعديل.");
    throw new Error(payload.error || "تعذر حفظ التغيير. تحقق من الاتصال ثم حاول مجددًا.");
  }
  return payload;
}

const experienceOptions = ["متاح للبدء فورًا", "خلال أسبوعين", "خلال شهر", "حسب الاتفاق"];
const ratingDescriptions = RATING_RUBRIC.map((rating) => rating.label);

function skillList(value: string) {
  const skills = Array.from(new Set(value.split(/[,،]/).map((skill) => skill.trim()).filter(Boolean)));
  if (skills.length > 12 || skills.some((skill) => skill.length > 60)) throw new Error("أضف حتى 12 مهارة، وبحد أقصى 60 حرفًا لكل مهارة.");
  return skills;
}

export function CandidateForm({ onClose, onCreated }: { onClose: () => void; onCreated: (candidate: Candidate) => void }) {
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({ fullName: "", city: "", phone: "", email: "", experience: "0", availability: "متاح للبدء فورًا", education: "", summary: "", skills: "", consent: false });
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const idempotency = useRef<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const setValue = (name: keyof typeof form, value: string | boolean) => setForm((current) => ({ ...current, [name]: value }));
  const steps = ["البيانات الأساسية", "الخبرة والتفرغ", "أسئلة البداية"];
  const move = (next: number) => { setError(""); setStep(next); scrollRef.current?.scrollTo({ top: 0 }); };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!formRef.current?.reportValidity()) return;
    if (step < 2) { move(step + 1); return; }
    if (!form.consent) { setError("يرجى تأكيد إبلاغ المرشح بحفظ بياناته لأغراض التوظيف."); return; }
    let skills: string[];
    try { skills = skillList(form.skills); } catch (failure) { setError(failure instanceof Error ? failure.message : "راجع المهارات المدخلة."); return; }
    setBusy(true); setError("");
    idempotency.current ??= crypto.randomUUID();
    try {
      const result = await request<{ candidate: Candidate }>("/api/candidates", "POST", { ...form, experience: Number(form.experience), skills, answers, consent: true }, { "Idempotency-Key": idempotency.current });
      onCreated(result.candidate);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "تعذر إضافة المرشح. حاول مجددًا."); }
    finally { setBusy(false); }
  };
  return <Modal title="إضافة مرشح جديد" subtitle="ابدأ بالأساسيات، وأكمل التقييم عندما تكون مستعدًا." onClose={onClose} busy={busy}>
    <div className="cf-steps" aria-label="مراحل إضافة المرشح">{steps.map((label, index) => <div key={label} className={`cf-step ${step === index ? "active" : step > index ? "complete" : ""}`} aria-current={step === index ? "step" : undefined}><span>{step > index ? <Check size={15} /> : index + 1}</span><b>{label}</b></div>)}</div>
    <form ref={formRef} className="cf-form" onSubmit={submit}>
      <div className="cd-scroll" ref={scrollRef}>
        {step === 0 && <section className="cf-section"><div className="cf-section-label"><User size={19} /><h3>لنتعرّف على المرشح</h3></div><p className="cd-help">نستخدم بيانات التواصل لمتابعة طلب التوظيف فقط.</p><div className="cf-fields">
          <label className="field cf-full"><span>الاسم الكامل <b>*</b></span><input data-initial-focus autoComplete="name" required minLength={3} maxLength={100} value={form.fullName} onChange={(event) => setValue("fullName", event.target.value)} placeholder="اكتب اسم المرشح أو المرشحة" /></label>
          <label className="field"><span>رقم الجوال <b>*</b></span><input type="tel" inputMode="tel" autoComplete="tel" required minLength={7} maxLength={25} value={form.phone} onChange={(event) => setValue("phone", event.target.value)} placeholder="+966 5X XXX XXXX" dir="ltr" /></label>
          <label className="field"><span>المدينة / نطاق العمل <b>*</b></span><input autoComplete="address-level2" required minLength={2} maxLength={80} value={form.city} onChange={(event) => setValue("city", event.target.value)} placeholder="مثال: الرياض" /></label>
          <label className="field cf-full"><span>البريد الإلكتروني <small>اختياري</small></span><input type="email" autoComplete="email" maxLength={200} value={form.email} onChange={(event) => setValue("email", event.target.value)} placeholder="name@example.com" dir="ltr" /></label>
        </div><div className="cd-info"><ShieldCheck size={19} /><p>التقييم يعتمد على المهارات والأداء المهني. لا نحتاج العمر أو الحالة الاجتماعية أو الصورة الشخصية.</p></div></section>}
        {step === 1 && <section className="cf-section"><div className="cf-section-label"><ClipboardList size={19} /><h3>الخبرة المناسبة للدور</h3></div><p className="cd-help">يمكن التقديم دون خبرة سابقة، وتوثيق أمثلة من الدراسة أو التطوع.</p><div className="cf-fields">
          <label className="field"><span>سنوات الخبرة ذات الصلة <b>*</b></span><input type="number" required min={0} max={50} step={1} value={form.experience} onChange={(event) => setValue("experience", event.target.value)} inputMode="decimal" /></label>
          <label className="field"><span>موعد التفرغ للبدء <b>*</b></span><select value={form.availability} onChange={(event) => setValue("availability", event.target.value)}>{experienceOptions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="field cf-full"><span>التعليم / التدريب المرتبط بالعمل <small>اختياري</small></span><input maxLength={160} value={form.education} onChange={(event) => setValue("education", event.target.value)} placeholder="مثل: إدارة أعمال، تدريب في المبيعات" /></label>
          <label className="field cf-full"><span>المهارات <small>افصل بينها بفاصلة</small></span><input maxLength={600} value={form.skills} onChange={(event) => setValue("skills", event.target.value)} placeholder="مبيعات B2B، إدارة العملاء، التفاوض" /></label>
          <label className="field cf-full"><span>نبذة مهنية <small>اختياري</small></span><textarea rows={4} maxLength={2000} value={form.summary} onChange={(event) => setValue("summary", event.target.value)} placeholder="خبرات سابقة، إنجاز عملي، أو ما الذي يضيفه المرشح لفريق الفورانس…" /></label>
        </div></section>}
        {step === 2 && <section className="cf-section"><div className="cf-section-label"><MessageSquare size={19} /><h3>بداية لمقابلة أفضل</h3></div><p className="cd-help">هذه الإجابات اختيارية عند الإضافة. يمكنك إكمال الأسئلة الـ15 من ملف المرشح لاحقًا.</p><div className="cf-questions">{QUESTIONS.slice(0, 3).map((question, index) => <label className="field" key={question.id}><span><em className="cf-question-index">{index + 1}</em>{question.text}</span><textarea rows={3} maxLength={3000} value={answers[question.id] ?? ""} onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))} placeholder="سجّل إجابة المرشح كما وردت…" /></label>)}</div><label className="cf-consent"><input type="checkbox" required checked={form.consent} onChange={(event) => setValue("consent", event.target.checked)} /><span>أؤكد إبلاغ المرشح بحفظ بياناته وإجاباته وتقييمه لدى الفورانس لأغراض التوظيف.</span></label><div className="cd-info"><CheckCircle2 size={19} /><p>سيُحفظ الطلب بحالة «جديد». تبدأ الدرجة عند إدخال تقييم المقابلة، ويظل قرار الاختيار بيدك.</p></div></section>}
        {error && <p className="cd-message error" role="alert">{error}</p>}
      </div>
      <footer className="cd-footer"><span className="cf-progress-copy">الخطوة {step + 1} من 3</span><div className="cd-actions">{step > 0 && <button className="button secondary" type="button" onClick={() => move(step - 1)} disabled={busy}>السابق</button>}<button className="button primary" type="submit" disabled={busy}>{busy ? <LoaderCircle className="cd-spin" size={18} /> : step === 2 ? <Check size={18} /> : null}{busy ? "جارٍ الحفظ…" : step === 2 ? "حفظ المرشح" : "متابعة"}</button></div></footer>
    </form>
  </Modal>;
}

type DetailProps = { candidate: Candidate; criteria: Criterion[]; onClose: () => void; onUpdated: (candidate: Candidate) => void; onDeleted: (id: string) => void };

function profileDraft(candidate: Candidate) {
  return { fullName: candidate.fullName, city: candidate.city, phone: candidate.phone, email: candidate.email, experience: String(candidate.experience), availability: candidate.availability, education: candidate.education ?? "", skills: candidate.skills.join("، ") };
}

function localDateTime(value: string | null) { if (!value) return ""; const date = new Date(value); if (Number.isNaN(date.valueOf())) return ""; const local = new Date(date.valueOf() - date.getTimezoneOffset() * 60_000); return local.toISOString().slice(0, 16); }
function formatDate(value: string) { return new Intl.DateTimeFormat("ar", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
function initials(name: string) { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join(" "); }

export function CandidateDetail({ candidate, criteria, onClose, onUpdated, onDeleted }: DetailProps) {
  const [record, setRecord] = useState(candidate);
  const [tab, setTab] = useState<"profile" | "assessment" | "interview">("profile");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [summary, setSummary] = useState(candidate.summary);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profile, setProfile] = useState(() => profileDraft(candidate));
  const [answers, setAnswers] = useState<Record<string, string>>(candidate.answers);
  const [scores, setScores] = useState<Record<string, number>>(candidate.scores);
  const [evidence, setEvidence] = useState("");
  const [status, setStatus] = useState<Candidate["status"]>(candidate.status);
  const [decisionNote, setDecisionNote] = useState("");
  const [interviewType, setInterviewType] = useState(candidate.interviewType || "حضورية");
  const [interviewNotes, setInterviewNotes] = useState(candidate.interviewNotes || "");
  const [note, setNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const panelId = useId();
  const previousId = useRef(candidate.id);
  useEffect(() => {
    setRecord(candidate);
    if (previousId.current === candidate.id) return;
    previousId.current = candidate.id;
    setProfile(profileDraft(candidate)); setProfileEditing(false);
    setSummary(candidate.summary); setAnswers(candidate.answers); setScores(candidate.scores); setStatus(candidate.status);
    setInterviewType(candidate.interviewType || "حضورية"); setInterviewNotes(candidate.interviewNotes || ""); setTab("profile"); setError(""); setSuccess(""); setEvidence(""); setDecisionNote(""); setNote(""); setConfirmDelete(false);
  }, [candidate]);
  const ratedCount = criteria.filter((criterion) => Number.isInteger(scores[criterion.id]) && scores[criterion.id] >= 1 && scores[criterion.id] <= 5).length;
  const previewScore = calculateScore(scores, criteria);
  const patch = async (body: Record<string, unknown>, message: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true); setError(""); setSuccess("");
    try { const result = await request<{ candidate: Candidate }>(`/api/candidates/${encodeURIComponent(record.id)}`, "PATCH", { ...body, version: record.version }); setRecord(result.candidate); if (body.status !== undefined) setStatus(result.candidate.status); onUpdated(result.candidate); setSuccess(message); return true; }
    catch (failure) { setError(failure instanceof Error ? failure.message : "تعذر حفظ التعديل."); return false; }
    finally { setBusy(false); }
  };
  const saveAssessment = async (event: FormEvent) => { event.preventDefault(); const saved = await patch({ scores, answers, ...(evidence.trim() ? { note: evidence.trim() } : {}) }, previewScore === null ? "حُفظت مسودّة التقييم. أكمل جميع المحاور لإظهار الدرجة النهائية." : "تم حفظ التقييم والإجابات وتحديث الدرجة."); if (saved) setEvidence(""); };
  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    let skills: string[];
    try { skills = skillList(profile.skills); } catch (failure) { setError(failure instanceof Error ? failure.message : "راجع المهارات المدخلة."); return; }
    if (await patch({ ...profile, experience: Number(profile.experience), skills }, "تم حفظ البيانات الأساسية وتحديث الملف.")) setProfileEditing(false);
  };
  const saveStatus = async (event: FormEvent) => { event.preventDefault(); if ((status === "hired" || status === "rejected") && decisionNote.trim().length < 10) { setError("اكتب سبب القرار في 10 أحرف على الأقل لتوثيق الاختيار."); return; } const saved = await patch({ status, ...(decisionNote.trim() ? { note: decisionNote.trim() } : {}) }, "تم حفظ الحالة وتوثيق القرار."); if (saved) setDecisionNote(""); };
  const saveInterview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Read the native control directly: some browsers and autofill paths do not
    // dispatch React's change event for datetime-local inputs.
    const interviewAt = String(new FormData(event.currentTarget).get("interviewAt") ?? "");
    const date = new Date(interviewAt);
    if (!interviewAt || Number.isNaN(date.valueOf())) { setError("حدد تاريخًا ووقتًا صالحين للمقابلة."); return; }
    await patch({ interviewAt: date.toISOString(), interviewType, interviewNotes, status: "interview" }, "تم حفظ موعد المقابلة في الملف.");
  };
  const saveNote = async (event: FormEvent) => { event.preventDefault(); if (!note.trim()) return; const saved = await patch({ note: note.trim() }, "تم حفظ الملاحظة."); if (saved) setNote(""); };
  const remove = async () => { if (busy) return; setBusy(true); setError(""); try { await request(`/api/candidates/${encodeURIComponent(record.id)}`, "DELETE", { version: record.version }); onDeleted(record.id); } catch (failure) { setError(failure instanceof Error ? failure.message : "تعذر حذف المرشح."); } finally { setBusy(false); } };
  const downloadCalendar = () => {
    if (!record.interviewAt) return;
    const encode = (value: string) => value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
    const timestamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const start = new Date(record.interviewAt);
    const content = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Elvorance//Recruitment//AR", "CALSCALE:GREGORIAN", "BEGIN:VEVENT", `UID:${record.id}@elvorance-recruitment`, `DTSTAMP:${timestamp(new Date())}`, `DTSTART:${timestamp(start)}`, `DTEND:${timestamp(new Date(start.valueOf() + 60 * 60_000))}`, `SUMMARY:${encode(`الفورانس — مقابلة ${record.fullName}`)}`, `DESCRIPTION:${encode(`نوع المقابلة: ${record.interviewType || "غير محدد"}\n${record.interviewNotes || ""}`)}`, "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
    const objectUrl = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a"); link.href = objectUrl; link.download = `interview-${record.id}.ics`; link.click(); setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  };
  const tabs = [{ id: "profile" as const, label: "ملف المرشح", icon: User }, { id: "assessment" as const, label: "التقييم", icon: ClipboardList }, { id: "interview" as const, label: "المقابلة والملاحظات", icon: CalendarDays }];
  return <Modal title="ملف المرشح" subtitle={record.isDemo ? "ملف توضيحي — بيانات افتراضية للتجربة" : "تفاصيل الطلب والتقييم وسجل المتابعة"} onClose={onClose} busy={busy} wide>
    <section className="cd-profile-header"><div className="cd-person"><span className="cd-person-avatar">{initials(record.fullName)}</span><div><h3>{record.fullName}</h3><p><MapPin size={14} />{record.city}<span className="cd-dot-separator">·</span>{record.experience} سنوات خبرة</p><span className={`pill status-${record.status}`}>{STATUS_LABELS[record.status]}</span></div></div><div className="cd-total"><strong>{record.score === null ? "—" : record.score}</strong><span>{record.score === null ? "لم يكتمل التقييم" : "من 100"}</span></div></section>
    <div className="cd-tabs" role="tablist" aria-label="أقسام ملف المرشح">{tabs.map(({ id, label, icon: Icon }, index) => <button key={id} type="button" role="tab" id={`${panelId}-${id}-tab`} aria-selected={tab === id} aria-controls={`${panelId}-${id}-panel`} tabIndex={tab === id ? 0 : -1} onClick={() => { setTab(id); setError(""); setSuccess(""); }} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); const next = tabs[(index + (event.key === "ArrowLeft" ? 1 : tabs.length - 1)) % tabs.length]; setTab(next.id); document.getElementById(`${panelId}-${next.id}-tab`)?.focus(); } }}><Icon size={17} /><span>{label}</span></button>)}</div>
    <div className="cd-scroll cd-detail-scroll">
      {error && <p className="cd-message error" role="alert">{error}</p>}{success && <p className="cd-message success" role="status"><CheckCircle2 size={17} />{success}</p>}
      <div id={`${panelId}-${tab}-panel`} role="tabpanel" aria-labelledby={`${panelId}-${tab}-tab`}>
        {tab === "profile" && <>
          <section className="cd-section">
            <div className="cd-profile-section-heading"><h4>البيانات المهنية</h4>{!profileEditing && <button type="button" className="button secondary cd-edit-profile-button" disabled={busy} onClick={() => { setProfile(profileDraft(record)); setProfileEditing(true); setError(""); setSuccess(""); }}><PencilLine size={15} />تعديل البيانات الأساسية</button>}</div>
            {profileEditing ? <form className="cd-profile-edit-form" onSubmit={saveProfile}>
              <div className="cf-fields">
                <label className="field cf-full"><span>الاسم الكامل <b>*</b></span><input required minLength={3} maxLength={120} autoComplete="name" value={profile.fullName} onChange={(event) => setProfile((current) => ({ ...current, fullName: event.target.value }))} /></label>
                <label className="field"><span>رقم الجوال <b>*</b></span><input type="tel" inputMode="tel" autoComplete="tel" required minLength={7} maxLength={30} dir="ltr" value={profile.phone} onChange={(event) => setProfile((current) => ({ ...current, phone: event.target.value }))} /></label>
                <label className="field"><span>المدينة / نطاق العمل <b>*</b></span><input required minLength={2} maxLength={80} autoComplete="address-level2" value={profile.city} onChange={(event) => setProfile((current) => ({ ...current, city: event.target.value }))} /></label>
                <label className="field cf-full"><span>البريد الإلكتروني <small>اختياري</small></span><input type="email" autoComplete="email" maxLength={254} dir="ltr" value={profile.email} onChange={(event) => setProfile((current) => ({ ...current, email: event.target.value }))} /></label>
                <label className="field"><span>سنوات الخبرة ذات الصلة <b>*</b></span><input type="number" required min={0} max={50} step={1} inputMode="numeric" value={profile.experience} onChange={(event) => setProfile((current) => ({ ...current, experience: event.target.value }))} /></label>
                <label className="field"><span>موعد التفرغ للبدء <b>*</b></span><input required minLength={2} maxLength={80} value={profile.availability} onChange={(event) => setProfile((current) => ({ ...current, availability: event.target.value }))} placeholder="مثل: خلال أسبوعين" /></label>
                <label className="field cf-full"><span>التعليم / التدريب <small>اختياري</small></span><input maxLength={160} value={profile.education} onChange={(event) => setProfile((current) => ({ ...current, education: event.target.value }))} /></label>
                <label className="field cf-full"><span>المهارات <small>افصل بينها بفاصلة</small></span><input maxLength={730} value={profile.skills} onChange={(event) => setProfile((current) => ({ ...current, skills: event.target.value }))} placeholder="مبيعات B2B، إدارة العملاء، التفاوض" /></label>
              </div>
              <div className="cd-section-actions"><button type="button" className="button secondary" disabled={busy} onClick={() => { setProfileEditing(false); setProfile(profileDraft(record)); }}>إلغاء التعديل</button><button type="submit" className="button primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="cd-spin" /> : <Save size={16} />}حفظ البيانات الأساسية</button></div>
            </form> : <>
              <div className="cd-contact-grid"><div><Phone size={17} /><span><small>رقم الجوال</small><b dir="ltr">{record.phone}</b></span></div><div><Mail size={17} /><span><small>البريد الإلكتروني</small><b dir="ltr">{record.email || "لم يُضف"}</b></span></div><div><CalendarDays size={17} /><span><small>موعد التفرغ</small><b>{record.availability}</b></span></div><div><FileText size={17} /><span><small>التعليم / التدريب</small><b>{record.education || "لم يُضف"}</b></span></div></div>
              {record.skills.length > 0 && <div className="cd-skills">{record.skills.map((skill) => <span key={skill}>{skill}</span>)}</div>}
            </>}
            <form onSubmit={(event) => { event.preventDefault(); void patch({ summary }, "تم حفظ النبذة المهنية."); }}><label className="field"><span>نبذة مهنية</span><textarea rows={3} maxLength={2000} value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="أضف ملخصًا لخبرات المرشح…" /></label><div className="cd-section-actions"><button type="submit" className="button secondary" disabled={busy}><Save size={16} />حفظ النبذة</button></div></form>
          </section>
          <section className="cd-section"><h4>حالة الطلب</h4><form onSubmit={saveStatus}><div className="cf-fields"><label className="field cf-full"><span>المرحلة الحالية</span><select value={status} onChange={(event) => setStatus(event.target.value as Candidate["status"])}>{Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value} disabled={(value === "hired" && record.score === null) || (value === "interview" && !record.interviewAt)}>{label}{value === "hired" && record.score === null ? " — أكمل التقييم" : value === "interview" && !record.interviewAt ? " — احجز موعدًا أولًا" : ""}</option>)}</select></label><label className="field cf-full"><span>سبب القرار / ملاحظة {(status === "hired" || status === "rejected") && <b>*</b>}</span><textarea rows={3} maxLength={2000} minLength={(status === "hired" || status === "rejected") ? 10 : undefined} required={status === "hired" || status === "rejected"} value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} placeholder="وثّق سبب تغيير الحالة، بالاستناد إلى متطلبات العمل…" /></label></div><p className="cd-help">الدرجة تدعم المقارنة. قرار الاختيار أو عدم الاختيار يُسجّل يدويًا مع السبب.</p><div className="cd-section-actions"><button type="submit" className="button primary" disabled={busy}><Save size={16} />حفظ الحالة</button></div></form></section>
          <section className="cd-section"><div className="cd-question-header"><div><h4>إجابات المقابلة</h4><p className="cd-help">{Object.values(answers).filter((answer) => answer.trim()).length} من {QUESTIONS.length} إجابة مسجلة</p></div><span className="cd-small-tag">أسئلة موحّدة</span></div><form onSubmit={(event) => { event.preventDefault(); void patch({ answers }, "تم حفظ إجابات المقابلة."); }}>{criteria.map((criterion, index) => <details key={criterion.id} className="cd-question-group" open={index === 0}><summary><span>{criterion.name}</span><b>{QUESTIONS.filter((question) => question.criterionId === criterion.id).length} أسئلة</b></summary><div>{QUESTIONS.filter((question) => question.criterionId === criterion.id).map((question) => <label className="field" key={question.id}><span>{question.text}</span><textarea rows={3} maxLength={3000} value={answers[question.id] || ""} onChange={(event) => setAnswers((current) => ({ ...current, [question.id]: event.target.value }))} placeholder="سجّل إجابة المرشح، مع مثال إن أمكن…" /><small className="cd-answer-hint">ما نبحث عنه: {question.hint}</small></label>)}</div></details>)}<div className="cd-section-actions"><button className="button primary" type="submit" disabled={busy}><Save size={16} />حفظ الإجابات</button></div></form></section>
          <section className="cd-record-meta"><span>أُضيف: {formatDate(record.createdAt)}</span><span>آخر تحديث: {formatDate(record.updatedAt)}</span></section>
          <div className="cd-delete-area">{!confirmDelete ? <button className="cd-delete-link" type="button" onClick={() => setConfirmDelete(true)} disabled={busy}><Trash2 size={16} />حذف ملف المرشح</button> : <div className="cd-delete-confirm"><h4>حذف الملف نهائيًا؟</h4><p>سيُحذف ملف {record.fullName} وإجاباته وتقييمه وملاحظاته. لا يمكن التراجع عن هذا الإجراء.</p><div className="cd-actions"><button className="button cd-danger" type="button" onClick={() => void remove()} disabled={busy}>{busy ? "جارٍ الحذف…" : "تأكيد الحذف"}</button><button className="button secondary" type="button" onClick={() => setConfirmDelete(false)} disabled={busy}>إلغاء</button></div></div>}</div>
        </>}
        {tab === "assessment" && <form onSubmit={saveAssessment}>
          <div className="cd-assessment-summary"><div><h4>تقييم المهارات المهنية</h4><p>{ratedCount} من {criteria.length} محاور مكتملة</p></div><div><strong>{previewScore === null ? "—" : previewScore}</strong><small>الدرجة بعد الحفظ / 100</small></div></div>
          <p className="cd-help">قيّم كل محور من 1 إلى 5 باستخدام إجابات المرشح والأمثلة العملية. لا تظهر درجة نهائية قبل اكتمال المحاور.</p>
          <div className="cd-rubric">{ratingDescriptions.map((description, index) => <span key={description}><b>{index + 1}</b>{description}</span>)}</div>
          {criteria.map((criterion) => <section key={criterion.id} className="cd-rating-block"><div className="cd-rating-title"><h4>{criterion.name}</h4><span>الوزن {criterion.weight}%</span></div><p>{criterion.description}</p><div className="cd-rating-choices" role="radiogroup" aria-label={`درجة ${criterion.name}`}>{[1, 2, 3, 4, 5].map((rating) => <button type="button" role="radio" aria-checked={scores[criterion.id] === rating} aria-label={`${rating} من 5: ${ratingDescriptions[rating - 1]}`} tabIndex={(scores[criterion.id] || 1) === rating ? 0 : -1} data-rating={rating} disabled={busy} onKeyDown={(event) => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) { event.preventDefault(); const next = ((rating - 1 + (["ArrowLeft", "ArrowDown"].includes(event.key) ? 1 : 4)) % 5) + 1; setScores((current) => ({ ...current, [criterion.id]: next })); event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`[data-rating="${next}"]`)?.focus(); } }} title={RATING_RUBRIC[rating - 1].description} key={rating} onClick={() => setScores((current) => ({ ...current, [criterion.id]: rating }))} className={scores[criterion.id] === rating ? "selected" : ""}><b>{rating}</b></button>)}</div><div className="cd-rating-meta"><span>{scores[criterion.id] ? `${scores[criterion.id]} من 5 · ${ratingDescriptions[scores[criterion.id] - 1]}` : "لم يُقيّم بعد"}</span>{scores[criterion.id] && <button type="button" onClick={() => setScores((current) => { const next = { ...current }; delete next[criterion.id]; return next; })}>مسح الدرجة</button>}</div></section>)}
          <label className="field cd-evidence"><span>دليل التقييم / ملاحظات المقيم</span><textarea maxLength={2000} rows={4} value={evidence} onChange={(event) => setEvidence(event.target.value)} placeholder="مثال: شرح الاحتياج بوضوح، ووثّق الخطوة التالية، ويحتاج تدريبًا على معالجة اعتراض السعر…" /></label><div className="cd-info"><ShieldCheck size={19} /><p>الحساب: مجموع (درجة المحور ÷ 5 × وزنه). الدرجة 1 في كل المحاور تساوي 20 من 100، والدرجة 5 تساوي 100.</p></div><div className="cd-section-actions"><button className="button primary" type="submit" disabled={busy}>{busy ? <LoaderCircle size={17} className="cd-spin" /> : <Save size={17} />}{previewScore === null ? "حفظ مسودة التقييم" : "حفظ التقييم"}</button></div>
        </form>}
        {tab === "interview" && <>
          <section className="cd-section"><div className="cf-section-label"><CalendarDays size={20} /><h4>موعد المقابلة</h4></div>{record.interviewAt && <div className="cd-scheduled"><span><b>{formatDate(record.interviewAt)}</b><small>{record.interviewType}</small></span><button className="button secondary" type="button" onClick={downloadCalendar}><Download size={16} />التقويم</button></div>}<form onSubmit={saveInterview}><div className="cf-fields"><label className="field"><span>التاريخ والوقت <b>*</b></span><input key={`${record.id}:${record.interviewAt ?? "unscheduled"}`} name="interviewAt" type="datetime-local" required defaultValue={localDateTime(record.interviewAt)} /></label><label className="field"><span>نوع المقابلة</span><select value={interviewType} onChange={(event) => setInterviewType(event.target.value)}>{Array.from(new Set([interviewType, "حضورية", "مرئية", "هاتفية"])).filter(Boolean).map((type) => <option key={type}>{type}</option>)}</select></label><label className="field cf-full"><span>المكان / تفاصيل المقابلة</span><textarea rows={3} maxLength={2000} value={interviewNotes} onChange={(event) => setInterviewNotes(event.target.value)} placeholder="مكان اللقاء أو رابط الاجتماع وملاحظات التحضير…" /></label></div><p className="cd-help">يُعرض الموعد بالتوقيت المحلي لجهازك. الحفظ ينظم الموعد داخل الملف، ولا يرسل دعوة أو رسالة إلى المرشح.</p><div className="cd-section-actions">{record.interviewAt && <button className="button secondary" type="button" disabled={busy} onClick={async () => { if (await patch({ interviewAt: null, interviewType: null, interviewNotes: null, ...(record.status === "interview" ? { status: "review" } : {}) }, "تم إلغاء الموعد المحفوظ.")) { setInterviewNotes(""); } }}>إلغاء الموعد</button>}<button className="button primary" type="submit" disabled={busy}><Save size={16} />حفظ الموعد</button></div></form></section>
          <section className="cd-section"><h4>ملاحظات الفريق</h4><form onSubmit={saveNote}><label className="field"><span className="cd-sr-only">ملاحظة جديدة</span><textarea rows={3} required minLength={3} maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="أضف ملاحظة مهنية أو الخطوة التالية…" /></label><div className="cd-section-actions"><button className="button primary" type="submit" disabled={busy || note.trim().length < 3}><MessageSquare size={16} />إضافة ملاحظة</button></div></form><div className="cd-note-list">{record.notes.length === 0 ? <div className="cd-empty-notes"><MessageSquare size={24} /><p>لا توجد ملاحظات بعد</p><span>وثّق ما يساعدك على اتخاذ قرار واضح.</span></div> : [...record.notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((entry) => <article className="cd-note" key={entry.id}><div><span className="cd-note-avatar"><User size={15} /></span><b>فريق التوظيف</b><time dateTime={entry.createdAt}>{formatDate(entry.createdAt)}</time></div><p>{entry.text}</p></article>)}</div></section>
        </>}
      </div>
    </div>
    <footer className="cd-footer"><span className="cd-save-hint"><ShieldCheck size={15} />بيانات خاصة بمساحة التوظيف</span><button className="button secondary" type="button" onClick={onClose} disabled={busy}>إغلاق الملف</button></footer>
  </Modal>;
}
