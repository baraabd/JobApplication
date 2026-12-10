'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, BriefcaseBusiness, CalendarDays, Check, CheckCheck, ChevronDown, CircleHelp, ClipboardCheck, Clock3, Cloud, Copy, FileCheck2, FileText, LoaderCircle, MapPin, Pause, Phone, Play, Search, ShieldCheck, Sparkles, Users, X } from 'lucide-react';
import questionData from '@/lib/assessment-data/questions.json';
import regionData from '@/lib/assessment-data/regions.json';
import catalog from '@/lib/assessment-data/catalog.json';
import type { AssessmentAnswer, AssessmentAnswers, AssessmentApplication, AssessmentResponse, AssessmentStageId, AvailabilityAnswer } from '@/lib/assessment-types';
import { isPhoneCountry, phoneCountryFlag, phoneInputFromStored } from '@/lib/phone';
import { ContactFields, contactProblem, normalizedContact, type ContactDraft } from './contact-fields';
import './assessment.css';

type Option = { id: string; label: string; durationMinutes?: number };
type Question = { id:string; stage:AssessmentStageId; title:string; type:'single'|'multi'|'availability'|'salary'; required:boolean; options:Option[]; hint?:string; minSelections?:number; maxSelections?:number; exclusiveOptionIds?:string[]; variants?:Record<string,{label:string;options:Option[]}>; modeMap?:Record<string,string> };
type Stage = {id:AssessmentStageId;title:string;description:string;estimatedMinutes:number;timeLimitSeconds:number|null;scored:boolean;weight:number;questionIds:string[]};
const stages = questionData.stages as Stage[];
const questions = questionData.questions as Question[];
const qMap = Object.fromEntries(questions.map(q=>[q.id,q]));
const stageIcons = [BookOpen, Users, BriefcaseBusiness, CalendarDays, Sparkles];
// Sites dispatch owns sign-in. Use a normal top-level link and a fixed,
// same-origin return path so the stored application resumes after sign-in.
const signInHref = '/signin-with-chatgpt?return_to=%2Fapply%3Fresume%3D1';
type AccessState = 'checking' | 'authenticated' | 'anonymous' | 'unavailable';
const number = (n:number) => new Intl.NumberFormat('ar-SY').format(n);
const array = (a?:AssessmentAnswer):string[] => Array.isArray(a)?a:[];
const hours = (a?:AssessmentAnswer) => a&&!Array.isArray(a)?Object.values(a).reduce((s,v)=>s+v.length*2,0):0;
function optionsFor(q:Question,answers:AssessmentAnswers):Option[] {
  if(q.type!=='salary')return q.options;
  return q.variants?.[q.modeMap?.[array(answers.q45)[0]]??'flexible']?.options??[];
}
function answerValid(q:Question,answers:AssessmentAnswers):boolean {
  const a=answers[q.id];
  if(q.type==='availability')return hours(a)>0;
  const values=array(a),options=optionsFor(q,answers);
  if(!values.every(v=>options.some(o=>o.id===v)))return false;
  if(q.type==='multi')return values.length>=(q.minSelections??1)&&values.length<=(q.maxSelections??options.length)&&(!values.some(v=>q.exclusiveOptionIds?.includes(v))||values.length===1);
  return values.length===1;
}
function answerText(q:Question,answers:AssessmentAnswers):string {
  const a=answers[q.id];
  if(q.type==='availability'&&a&&!Array.isArray(a))return qMap.q46.options.filter(o=>a[o.id]?.length).map(day=>day.label+': '+a[day.id].map(id=>q.options.find(o=>o.id===id)?.label).join('، ')).join(' · ')||'لم تحدد فترات';
  return array(a).map(id=>optionsFor(q,answers).find(o=>o.id===id)?.label).filter(Boolean).join('، ')||'دون إجابة';
}
class RequestError extends Error {code:string; constructor(message:string,code=''){super(message);this.code=code;}}
async function api(path='/api/assessment',method='GET',body?:unknown):Promise<AssessmentResponse>{
  const response=await fetch(path,{method,headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({error:'تعذر قراءة استجابة الخادم. أعد المحاولة.'})) as AssessmentResponse & {error?:string;code?:string};
  if(!response.ok)throw new RequestError(data.error||'تعذر إتمام العملية الآن.',data.code||(response.status===401?'AUTH_REQUIRED':''));
  return data;
}
function Brand(){return <a href="/" className="af-brand" aria-label="الفورانس، صفحة البداية"><img src="/favicon.svg" width="40" height="40" alt=""/><span><b>الفورانس</b><small lang="en">ELVORANCE</small></span></a>;}
function Policy({compact=false}:{compact?:boolean}) {
 return <div className={'af-policy '+(compact?'compact':'')}>
  <div className="af-policy-grid"><div><span>الدوام الكامل</span><strong>٣٥٬٠٠٠ <small>ل.س جديدة / شهر</small></strong><p>٤٨ ساعة أسبوعيًا · ٨ ساعات يوميًا · ٦ أيام</p></div><div><span>الدوام الجزئي المرجعي</span><strong>١٧٬٥٠٠ <small>ل.س جديدة / شهر</small></strong><p>٢٤ ساعة أسبوعيًا · جدول يُتفق عليه</p></div></div>
  <p className="af-policy-note">الأساسي قبل العمولات والبدلات. يُثبت الأجر والجدول والحقوق في عرض العمل النهائي.</p>
  {!compact&&<><div className="af-facts"><p><Check size={18}/><span><b>راحة وإجازات:</b> راحة أسبوعية للنمطين، واستحقاق مقترح ٣ أيام عمل شهريًا، دون اشتراط تجميع ٢٠ يومًا. يُراعى الاستحقاق القانوني الأعلى.</span></p><p><Check size={18}/><span><b>حساب الراتب:</b> حسب الدوام المتفق عليه والإجازات المدفوعة؛ لا يُشترط إكمال ٢٠٠ ساعة فعلية ثابتة كل شهر.</span></p><p><Check size={18}/><span><b>مصروف العمل:</b> تنقل حتى ٦٬٠٠٠ واتصال حتى ١٬٥٠٠ شهريًا بحسب المصروف الفعلي المعتمد. التنقل للجزئي لا يُخفض تلقائيًا للنصف.</span></p></div><div className="af-commission"><h4>كيف تُحسب العمولة؟</h4><p>٨٪ للباقات F01–F04، و٦٪ للباقات F05–F09، و٣٪ للباقات F10–F12. للخدمات الشهرية F13–F14: ٥٪ من أول ١٢ دفعة محصلة. التجديد الذي تتابعه فعليًا: ٢٪ دون جمع نسبتين على المبلغ نفسه.</p><div><b>مثال حسابي</b><span>١٠٠٬٠٠٠ صافي تحصيل مؤهل × ٨٪ = <strong>٨٬٠٠٠ ليرة جديدة</strong></span></div><p>تُستبعد الضرائب والرسوم المحولة للغير والمبالغ المستردة. الإحالة: ٤٠٪ لصاحب الإحالة و٦٠٪ لصاحب الإغلاق من العمولة نفسها.</p></div></>}
 </div>;
}
function Guide({onClose}:{onClose:()=>void}) {
 const dialog=useRef<HTMLDialogElement>(null);const [tab,setTab]=useState<'company'|'products'|'policy'|'regions'>('company');
 useEffect(()=>{dialog.current?.showModal();const old=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=old;};},[]);
 return <dialog ref={dialog} className="af-guide" onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget)onClose();}} aria-labelledby="af-guide-title"><header><div><span className="af-eyebrow">مرجعك قبل التقديم وأثناءه</span><h2 id="af-guide-title">دليل الفورانس</h2></div><button className="af-icon-button" onClick={onClose} aria-label="إغلاق الدليل"><X/></button></header><nav className="af-guide-tabs" aria-label="أقسام الدليل">{([['company','عن الشركة'],['products','الخدمات'],['policy','الدوام والأجر'],['regions','مناطق العمل']] as const).map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)} aria-pressed={tab===id}>{label}</button>)}</nav><div className="af-guide-body">
 {tab==='company'&&<><h3>حلول تبدأ من حاجة العميل</h3><p>تعمل الفورانس على الحضور الرقمي والمواقع والمتاجر والأنظمة والتطبيقات، بحسب الحاجة والنطاق المعتمد. دور المندوب هو فهم العمل، وتوثيق الاحتياج، وترتيب العرض والمتابعة مع الفريق المختص.</p><div className="af-learning-cards"><article><BookOpen/><h4>اعرف ما تعرضه</h4><p>الموقع التعريفي يعرض الخدمات ووسائل التواصل. المتجر ينظم المنتجات والطلبات. CRM ينظم العملاء والفرص والعروض والمتابعة. أنظمة المخزون تنظم المبيعات والمشتريات والمرتجعات.</p></article><article><ShieldCheck/><h4>قدّم وعدًا يمكن الوفاء به</h4><p>لا تضمن ترتيبًا أولًا على Google، أو توثيق ملف نشاط تجاري في سورية. يمكن إعداد الموقع والبيانات وطلب الفهرسة دون ضمان النتيجة. السعر والخصم والتسليم تحتاج اعتمادًا.</p></article><article><BriefcaseBusiness/><h4>وثّق ثم تابع</h4><p>الأنظمة الكبيرة وERP تحتاج جلسة اكتشاف فني وعرضًا مرحليًا. دوّن الاحتياج والمرحلة والخطوة التالية وموعدها. أحِل العملاء خارج منطقتك مع حفظ حق الإحالة، واستخدم قنوات الدفع المعتمدة.</p></article></div><div className="af-callout"><CircleHelp size={20}/><p>شاهد الفيلم في صفحة البداية، ثم راجع الخدمات والعمولات هنا قبل بدء أسئلة الشركة. رموز المناطق في الفيلم توضيحية؛ قائمة حلب الحالية موجودة في تبويب مناطق العمل.</p></div><button className="af-btn secondary" onClick={()=>setTab('products')}>استعرض الخدمات المقترحة</button></>}
 {tab==='products'&&<><h3>من الحضور الرقمي إلى الأنظمة المتكاملة</h3><p>{catalog.notice}</p><p className="af-small">الأسعار تقديرية بالليرة السورية الجديدة. {catalog.externalCostsNote}</p><div className="af-products">{catalog.products.map(p=><details key={p.id}><summary><span className="af-product-code">{p.id}</span><span><b>{p.name}</b><small>{number(p.minPrice)}–{number(p.maxPrice)} ل.س جديدة</small></span><ChevronDown size={18}/></summary><div><p>{p.description}</p><ul>{p.scope.map(s=><li key={s}>{s}</li>)}</ul><p>{p.priceNote}</p><div className="af-product-status"><span>{p.status}</span><b>عمولة {number(p.commissionPercent)}٪</b></div></div></details>)}</div></>}
 {tab==='policy'&&<><h3>جدول واضح، واستحقاق واضح</h3><p>هذه سياسة العمل المقترحة للنموذج. المواعيد التي تختارها تعبّر عن توافرك، ويعتمد الجدول النهائي بالاتفاق.</p><Policy/></>}
 {tab==='regions'&&<><h3>تغطية مدينة حلب</h3><p>{regionData.notice}</p><div className="af-region-directory">{regionData.sectors.map(r=><details key={r.id}><summary>{r.name}<ChevronDown size={18}/></summary><p>{r.areas.join('، ')}</p></details>)}</div><h4>امتدادات تحتاج تكليفًا منفصلًا</h4><p>{regionData.annex.map(r=>r.name).join('، ')}.</p><div className="af-callout"><MapPin size={20}/><p>التفضيل لا يُعد تكليفًا. تعتمد الإدارة الحدود ومسار الزيارات وإمكانية الوصول، ويُنسق العمل خارج المنطقة في سجل العميل.</p></div></>}
 </div></dialog>;
}

export default function Assessment(){
 const [application,setApplication]=useState<AssessmentApplication|null>(null),[draft,setDraft]=useState<AssessmentAnswers>({});
 const [user,setUser]=useState({name:'',email:''}),[loaded,setLoaded]=useState(false),[view,setView]=useState<'home'|'setup'|'flow'|'review'|'success'>('home');
 const [access,setAccess]=useState<AccessState>('checking');
 const accessRef=useRef<AccessState>('checking');
 const [stageIndex,setStageIndex]=useState(0),[questionIndex,setQuestionIndex]=useState(0),[guide,setGuide]=useState(false);
 const [busy,setBusy]=useState(false),[sync,setSync]=useState<'saved'|'saving'|'pending'|'error'>('saved'),[error,setError]=useState(''),[conflict,setConflict]=useState(false);
 const [primary,setPrimary]=useState(''),[alternatives,setAlternatives]=useState<string[]>([]),[search,setSearch]=useState(''),[consent,setConsent]=useState(false);
 const [contact,setContact]=useState<ContactDraft>({phone:'',phoneCountry:'SY',email:''}),[countrySource,setCountrySource]=useState<'network'|'default'|null>(null);
 const contactRef=useRef<ContactDraft>({phone:'',phoneCountry:'SY',email:''}),contactDirty=useRef(false),contactEdited=useRef(false);
 const [tick,setTick]=useState(Date.now()),[copied,setCopied]=useState(false),[canReview,setCanReview]=useState(false);
 const appRef=useRef<AssessmentApplication|null>(null),draftRef=useRef<AssessmentAnswers>({}),clockOffset=useRef(0),queue=useRef<Promise<unknown>>(Promise.resolve()),blocked=useRef(false),expiryFetched=useRef('');
 const top=useRef<HTMLElement>(null);
 const updateAccess=useCallback((state:AccessState)=>{accessRef.current=state;setAccess(state);},[]);
 const requestFailed=useCallback((error:unknown,fallback:string)=>{
  if(error instanceof RequestError&&error.code==='AUTH_REQUIRED'){
   updateAccess('anonymous');setCanReview(false);
   setError(appRef.current?'انتهت جلسة الدخول. سجّل الدخول بالحساب نفسه للمتابعة. إجاباتك المحفوظة باقية؛ التغييرات التي لم تُحفظ لا تنتقل عند مغادرة الصفحة.':'سجّل الدخول بحساب ChatGPT لحفظ طلبك والعودة إليه لاحقًا.');
   return;
  }
  setError(error instanceof Error?error.message:fallback);
  if(error instanceof RequestError&&['VERSION_CONFLICT','STAGE_EXPIRED','STAGE_LOCKED','ASSESSMENT_SUBMITTED','ASSESSMENT_VERSION_CONFLICT','ASSESSMENT_CONFLICT'].includes(error.code)){blocked.current=true;setConflict(true);}
 },[updateAccess]);
 const apply=useCallback((r:AssessmentResponse,replace=false)=>{
  updateAccess('authenticated');
  appRef.current=r.application;setApplication(r.application);if(r.user)setUser(r.user);clockOffset.current=Date.parse(r.serverTime)-Date.now();
  if(replace){
   const answers=r.application?.answers??{};draftRef.current=answers;setDraft(answers);setPrimary(r.application?.primaryRegion??'');setAlternatives(r.application?.alternativeRegions??[]);setSync('saved');
   if(r.application){
    const country=r.application.phoneCountry&&isPhoneCountry(r.application.phoneCountry)?r.application.phoneCountry:'SY';
    const next={phone:r.application.phone?phoneInputFromStored(r.application.phone,country):'',phoneCountry:country,email:r.application.email??''};
    contactRef.current=next;setContact(next);contactDirty.current=false;setCountrySource(null);
   }else if(!contactEdited.current&&r.countryHint&&isPhoneCountry(r.countryHint.country)){
    const next={...contactRef.current,phoneCountry:r.countryHint.country};contactRef.current=next;setContact(next);setCountrySource(r.countryHint.source);
   }
  }
 },[updateAccess]);
 const load=useCallback(async(resumeAfterSignIn=false)=>{
  setError('');updateAccess('checking');
  try{
   const r=await api();apply(r,true);blocked.current=false;setConflict(false);
   if(resumeAfterSignIn){
    const saved=r.application;
    if(!saved)setView('setup');
    else if(saved.status==='submitted')setView('success');
    else {const next=stages.findIndex(s=>!saved.stages[s.id].completedAt);if(next===-1)setView('review');else{setStageIndex(next);setQuestionIndex(Math.max(0,stages[next].questionIds.findIndex(id=>!answerValid(qMap[id],saved.answers))));setView('flow');}}
   }
  }catch(e){if(!(e instanceof RequestError&&e.code==='AUTH_REQUIRED'))updateAccess('unavailable');requestFailed(e,'تعذر الاتصال.');}
  finally{setLoaded(true);}
 },[apply,requestFailed,updateAccess]);
 useEffect(()=>{void load(new URLSearchParams(window.location.search).get('resume')==='1');},[load]);
 useEffect(()=>{
  const controller=new AbortController();
  void fetch('/api/admin/access',{cache:'no-store',signal:controller.signal}).then(async response=>{
   if(!response.ok)return;
   const access=await response.json() as {canReview?:boolean};
   if(!controller.signal.aborted)setCanReview(access.canReview===true);
  }).catch(()=>{});
  return()=>controller.abort();
 },[]);
 useEffect(()=>{const id=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(id);},[]);
 const save=useCallback(async()=>{
  const job=queue.current.catch(()=>{}).then(async()=>{
   const current=appRef.current;if(!current||current.status==='submitted')return;if(accessRef.current==='anonymous')throw new RequestError('سجّل الدخول للمتابعة.','AUTH_REQUIRED');if(blocked.current)throw new Error('أعد تحميل النسخة المحفوظة أولًا.');
   const changes:AssessmentAnswers={};for(const [id,a] of Object.entries(draftRef.current)){if(JSON.stringify(a)!==JSON.stringify(current.answers[id]))changes[id]=a;}
   const contactValues=contactDirty.current?normalizedContact(contactRef.current):null;
   if(contactValues&&contactValues.phone===current.phone&&contactValues.phoneCountry===current.phoneCountry&&contactValues.email===current.email)contactDirty.current=false;
   const contactPatch=contactDirty.current&&contactValues?contactValues:{};
   if(!Object.keys(changes).length&&!Object.keys(contactPatch).length){setSync(contactDirty.current?'pending':'saved');return;}
   setSync('saving');
   try{
    const r=await api('/api/assessment','PATCH',{version:current.version,answers:changes,...contactPatch});apply(r);setError('');
    const latestContact=normalizedContact(contactRef.current);
    if(latestContact&&latestContact.phone===r.application?.phone&&latestContact.phoneCountry===r.application?.phoneCountry&&latestContact.email===r.application?.email)contactDirty.current=false;
    setSync(JSON.stringify(draftRef.current)===JSON.stringify(r.application?.answers)&&!contactDirty.current?'saved':'pending');
   }
   catch(e){setSync('error');requestFailed(e,'تعذر حفظ الإجابات.');throw e;}
  });queue.current=job;return job;
 },[apply,requestFailed]);
 useEffect(()=>{if(!loaded||access!=='authenticated'||!appRef.current||appRef.current.status==='submitted')return;const id=setTimeout(()=>{void save().catch(()=>{});},700);return()=>clearTimeout(id);},[draft,contact,loaded,access,save]);
 useEffect(()=>{const prevent=(event:BeforeUnloadEvent)=>{if(sync==='pending'||sync==='saving'||sync==='error'){event.preventDefault();}};window.addEventListener('beforeunload',prevent);return()=>window.removeEventListener('beforeunload',prevent);},[sync]);
 const stage=stages[stageIndex],stageState=application?.stages[stage.id],q=qMap[stage.questionIds[questionIndex]];
 const remaining=stageState?.deadlineAt?Math.min(stage.timeLimitSeconds??Infinity,Math.max(0,Math.ceil((Date.parse(stageState.deadlineAt)-tick-clockOffset.current)/1000))):null;
 const locked=application?.status==='submitted'||!!(stage.scored&&stageState?.completedAt)||(remaining===0&&stage.scored);
 const answered=questions.filter(item=>answerValid(item,draft)).length;
 const completedStages=stages.filter(s=>application?.stages[s.id].completedAt).length;
 const missingDetails=questions.filter(item=>!stages.find(s=>s.id===item.stage)?.scored&&!answerValid(item,draft));
 useEffect(()=>{
  if(!application||!stage.scored||!stageState?.startedAt||stageState.completedAt||remaining!==0||expiryFetched.current===stageState.deadlineAt)return;
  expiryFetched.current=stageState.deadlineAt??'';
  void queue.current.catch(()=>{}).then(async()=>{try{const r=await api();apply(r,true);setError('انتهى وقت المرحلة. احتُفظ بالإجابات التي وصلت إلى الخادم ضمن الوقت. يمكنك الانتقال إلى المرحلة التالية.');blocked.current=false;setConflict(false);}catch(e){requestFailed(e,'انتهى وقت المرحلة. أعد الاتصال لتحديث الإجابات المحفوظة.');setSync('error');}});
 },[application,stage.scored,stageState,remaining,apply,requestFailed]);
 function updateContact(next:ContactDraft){
  if(accessRef.current!=='authenticated'||appRef.current?.status==='submitted'||busy||blocked.current)return;
  contactEdited.current=true;contactRef.current=next;setContact(next);setCountrySource(null);setError('');
  if(appRef.current){contactDirty.current=true;setSync('pending');}
 }
 function update(id:string,value:AssessmentAnswer){
  if(accessRef.current!=='authenticated'||appRef.current?.status==='submitted'||busy||blocked.current)return;
  const question=qMap[id],state=appRef.current?.stages[question.stage];
  if(stages.find(s=>s.id===question.stage)?.scored&&(state?.completedAt||(state?.deadlineAt&&Date.now()+clockOffset.current>=Date.parse(state.deadlineAt))))return;
  const next={...draftRef.current,[id]:value};
  if(id==='q45'&&qMap.q57.modeMap?.[array(value)[0]]!==qMap.q57.modeMap?.[array(draftRef.current.q45)[0]])delete next.q57;
  if(id==='q46'){const previous=next.q47&&!Array.isArray(next.q47)?next.q47:{};next.q47=Object.fromEntries(array(value).map(day=>[day,previous[day]??[]]));}
  draftRef.current=next;setDraft(next);setSync('pending');setError('');
 }
 function toggleOption(question:Question,id:string){
  const old=array(draftRef.current[question.id]);
  if(question.type!=='multi'){update(question.id,[id]);return;}
  let selected=old.includes(id)?old.filter(x=>x!==id):[...old.filter(x=>!question.exclusiveOptionIds?.includes(x)),id];
  if(question.exclusiveOptionIds?.includes(id))selected=old.includes(id)?[]:[id];
  if(selected.length>(question.maxSelections??question.options.length))return;
  update(question.id,selected);
 }
 function go(si:number,qi=0){setStageIndex(si);setQuestionIndex(qi);setView('flow');setError('');window.scrollTo({top:0,behavior:'instant'});setTimeout(()=>top.current?.focus({preventScroll:true}),30);}
 function resume(){if(accessRef.current!=='authenticated')return;const a=appRef.current;if(!a){setView('setup');return;}if(a.status==='submitted'){setView('success');return;}const next=stages.findIndex(s=>!a.stages[s.id].completedAt);if(next===-1){setView('review');return;}const first=stages[next].questionIds.findIndex(id=>!answerValid(qMap[id],draftRef.current));go(next,Math.max(0,first));}
 async function create(){
  if(accessRef.current!=='authenticated'||!primary||!consent)return;
  const problem=contactProblem(contactRef.current),values=normalizedContact(contactRef.current);
  if(problem||!values){setError(problem);return;}
  setBusy(true);setError('');try{const r=await api('/api/assessment','POST',{consent:true,primaryRegion:primary,alternativeRegions:alternatives,...values});apply(r,true);if(r.application?.status==='submitted')setView('success');else go(0);}catch(e){requestFailed(e,'تعذر بدء الطلب.');}finally{setBusy(false);}
 }
 async function stageAction(action:'start'|'complete'){
  if(accessRef.current!=='authenticated')return;
  setBusy(true);setError('');try{await save();const current=appRef.current;if(!current)return;const r=await api('/api/assessment/stage','POST',{version:current.version,stageId:stage.id,action});apply(r);if(action==='start'){setQuestionIndex(0);}else if(stageIndex<4)go(stageIndex+1);else{setView('review');window.scrollTo({top:0,behavior:'instant'});}}catch(e){requestFailed(e,'تعذر تحديث المرحلة.');}finally{setBusy(false);}
 }
 async function next(){
  if(questionIndex<stage.questionIds.length-1){setQuestionIndex(questionIndex+1);window.scrollTo({top:0,behavior:'instant'});return;}
  if(stageState?.completedAt){if(stageIndex<4)go(stageIndex+1);else setView('review');return;}
  const missing=stage.questionIds.findIndex(id=>!answerValid(qMap[id],draftRef.current));
  if(missing>=0&&remaining!==0){setQuestionIndex(missing);setError('راجع هذا السؤال لاستكمال المرحلة.');return;}
  await stageAction('complete');
 }
 async function submit(){
  if(accessRef.current!=='authenticated')return;
  const problem=contactProblem(contactRef.current);if(problem){setError(problem);return;}
  setBusy(true);setError('');try{
   await save();const current=appRef.current;if(!current)return;
   const savedContact=normalizedContact(contactRef.current);
   if(!savedContact||savedContact.phone!==current.phone||savedContact.phoneCountry!==current.phoneCountry||savedContact.email!==current.email)throw new Error('احفظ بيانات التواصل الصحيحة قبل إرسال الطلب.');
   const r=await api('/api/assessment/submit','POST',{version:current.version,confirmed:true});apply(r,true);setView('success');window.scrollTo({top:0,behavior:'instant'});
  }catch(e){requestFailed(e,'لم يتم إرسال الطلب. أعد المحاولة.');}finally{setBusy(false);}
 }
 function regionName(id:string){return regionData.sectors.find(r=>r.id===id)?.name??id;}
 const needsSignIn=access==='anonymous';
 const canEdit=access==='authenticated';
 const authMessage=application?'انتهت جلسة الدخول. سجّل الدخول بالحساب نفسه للمتابعة. إجاباتك المحفوظة باقية؛ التغييرات التي لم تُحفظ لا تنتقل عند مغادرة الصفحة.':'يمكنك الاطلاع على الدليل قبل التسجيل. لتقديم الطلب، سجّل الدخول بحساب ChatGPT لحفظ تقدمك والعودة إليه لاحقًا.';
 const errorPanel=(error||needsSignIn)&&<div className={needsSignIn?'af-access-notice':'af-error'} role={needsSignIn?'status':'alert'}><CircleHelp size={20}/><div><p>{needsSignIn?authMessage:error}</p>{needsSignIn?<a href={signInHref} target="_top" className="af-btn primary">تسجيل الدخول عبر ChatGPT</a>:conflict?<button onClick={()=>void load()}>تحميل نسخة الخادم واستبدال التغييرات غير المحفوظة</button>:access==='unavailable'||(!application&&loaded)?<button onClick={()=>void load()} disabled={access==='checking'}>إعادة الاتصال</button>:remaining===0&&stage.scored&&!stageState?.completedAt?<button onClick={()=>void load()}>تحديث الإجابات المحفوظة بعد انتهاء الوقت</button>:sync==='error'?<button onClick={()=>void save().catch(()=>{})}>إعادة محاولة الحفظ</button>:null}</div></div>;
 const primaryAction=needsSignIn?<a className="af-btn primary large" href={signInHref} target="_top"><ClipboardCheck size={20}/> سجّل الدخول لبدء طلبك</a>:access==='unavailable'?<button className="af-btn primary large" onClick={()=>void load()}><Cloud size={20}/> إعادة الاتصال</button>:<button className="af-btn primary large" onClick={resume} disabled={!loaded||access==='checking'}>{!loaded||access==='checking'?<><LoaderCircle className="spin" size={19}/> جارٍ التحقق من الحساب</>:application?.status==='submitted'?<><FileCheck2 size={20}/> عرض الطلب المرسل</>:application?<><Play size={18}/> متابعة طلبي</>:<>ابدأ طلب الانضمام <ClipboardCheck size={20}/></>}</button>;
 const contactError=contactProblem(contact);
 const activeTimer=application&&stages.find(s=>s.scored&&application.stages[s.id].startedAt&&!application.stages[s.id].completedAt);

 return <div className="af-app"><a href="#af-main" className="skip-link">انتقل إلى المحتوى</a><header className="af-header"><div className="af-header-inner"><Brand/><nav><span className="af-location"><MapPin size={16}/> حلب، سورية</span><button onClick={()=>setGuide(true)} className="af-guide-link" aria-label="دليل التقديم"><BookOpen size={18}/><span>دليل التقديم</span></button>{canReview&&<a href="/admin" className="af-admin-link">طلبات التقديم</a>}</nav></div></header>
 {view==='home'&&<main id="af-main" className="af-home"><section className="af-hero"><div className="af-hero-copy"><span className="af-kicker"><span/> انضم إلى فريق المبيعات الميدانية</span><h1>كل فرصة تبدأ<br/>بـ<span>محادثة جيدة.</span></h1><p>كن وجه الفورانس في حلب. تعرّف إلى خدماتنا، وأرنا كيف تفهم العميل وتبني معه خطوة العمل التالية.</p><div className="af-hero-actions">{primaryAction}<button className="af-text-button" onClick={()=>setGuide(true)}>تعرّف إلى الدور أولًا</button></div><p className="af-autosave-intro"><Cloud size={16}/> {canEdit?'تقدمك محفوظ تلقائيًا في حسابك':'تسجيل الدخول يحفظ تقدمك؛ رقم الهاتف للتواصل معك'}</p></div><div className="af-film-card"><div className="af-film-label"><span><span className="af-live-dot"/> تعرّف إلينا في ٥ دقائق</span><span>دليلك للميدان</span></div><video controls playsInline preload="metadata" poster="/media/guide-poster.svg" aria-label="فيلم الفورانس التعريفي للعمل الميداني"><source src="/media/field-guide.mp4" type="video/mp4"/><track kind="captions" src="/media/field-guide-ar.vtt" srcLang="ar" label="العربية" default/>متصفحك لا يدعم الفيديو. يمكنك قراءة دليل التقديم.</video><div className="af-film-caption"><span className="af-film-icon"><Play size={20}/></span><div><strong>مهمتك تبدأ من فهم العميل</strong><p>خدماتنا، مسؤولية منطقتك، وأصول المتابعة المهنية.</p></div></div></div></section>
 {errorPanel}<section className="af-overview" aria-label="معلومات النموذج"><div><Clock3/><span><strong>نحو ٤٥ دقيقة</strong><small>مع الفيلم والمراجعة</small></span></div><div><ClipboardCheck/><span><strong>٦٠ سؤالًا</strong><small>كل الإجابات باختيارات</small></span></div><div><LayersIcon/><span><strong>٥ مراحل واضحة</strong><small>خطوة واحدة في كل مرة</small></span></div><div><ShieldCheck/><span><strong>قرار بشري</strong><small>المهارات أولًا</small></span></div></section>
 <section className="af-journey"><div className="af-section-title"><span className="af-eyebrow">طريقك للانضمام</span><h2>لنتعرّف إلى بعضنا، خطوة بخطوة</h2><p>معرفة الدور، خبرتك، أسلوبك في الميدان، ثم جدولك وتوقعاتك.</p></div><div className="af-stage-cards">{stages.map((s,i)=>{const Icon=stageIcons[i];return <article key={s.id}><span className={'af-stage-icon color-'+i}><Icon size={23}/></span><span className="af-stage-label">المرحلة {number(i+1)}</span><h3>{s.title}</h3><p>{s.description}</p><div><span>{number(s.questionIds.length)} سؤالًا</span><span>{s.scored?<Clock3 size={14}/>:null}{number(s.estimatedMinutes)} دقائق</span></div></article>;})}</div></section>
 <section className="af-before"><div><span className="af-eyebrow">قبل أن تبدأ</span><h2>مساحة لتظهر مهاراتك</h2><p>اقرأ دليل الخدمات والعمولات بعد الفيلم. يمكنك الرجوع إليه أثناء التقديم.</p></div><div><p><CheckCheck/><span>المؤقت يعمل فقط في مرحلتي الشركة والمواقف الميدانية، ويبدأ بعد ضغطك «ابدأ المرحلة».</span></p><p><Pause/><span>يمكنك التوقف في المراحل الأخرى والمتابعة من حسابك. مؤقت المرحلة المحددة يستمر عند مغادرة الصفحة.</span></p><p><Users/><span>العمر والدراسة والدوام والراتب لا تدخل في درجة المهارات. نراجع كل طلب قبل اتخاذ أي قرار.</span></p></div></section><footer className="af-home-footer"><span>الفورانس · فريق المبيعات الميدانية</span><span>حلب، سورية</span></footer></main>}

 {view==='setup'&&<main id="af-main" className="af-setup"><button className="af-text-button" onClick={()=>setView('home')}>العودة إلى البداية</button><div className="af-section-title"><span className="af-eyebrow">تهيئة طلبك</span><h1>لنبدأ ببيانات التواصل</h1><p>أضف رقم هاتف للتواصل معك بعد مراجعة الطلب، ثم اختر المناطق المناسبة لجولاتك.</p></div>{errorPanel}<section className="af-panel af-contact-panel" aria-labelledby="af-setup-contact-title"><div className="af-contact-heading"><Phone size={22}/><div><h2 id="af-setup-contact-title">كيف نتواصل معك؟</h2><p>رقم الهاتف هو وسيلة التواصل الأساسية. البريد الإلكتروني اختياري.</p></div></div><ContactFields id="setup-contact" value={contact} onChange={updateContact} disabled={busy||!canEdit} countrySource={countrySource}/></section><div className="af-setup-grid"><section className="af-panel"><div className="af-region-intro"><h2>من أين تبدأ جولتك؟</h2><p>اختر قطاعًا أساسيًا، ويمكنك إضافة قطاعين بديلين.</p></div><div className="af-search"><Search size={20}/><input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="ابحث باسم الحي أو المنطقة في حلب" aria-label="البحث في قطاعات حلب"/></div><div className="af-region-selection"><span>{primary?'الأساسي: '+regionName(primary):'لم يُحدد القطاع الأساسي'}</span><small>البدائل: {number(alternatives.length)} / ٢</small></div><div className="af-regions">{regionData.sectors.filter(r=>(r.name+' '+r.areas.join(' ')).includes(search.trim())).map(r=><article className={primary===r.id?'selected':''} key={r.id}><div><h3>{r.name}</h3><p>{r.areas.join('، ')}</p></div><div className="af-region-actions"><button className={primary===r.id?'chosen':''} onClick={()=>{setPrimary(r.id);setAlternatives(a=>a.filter(x=>x!==r.id));}} aria-pressed={primary===r.id}>{primary===r.id?<Check size={16}/>:<MapPin size={16}/>} {primary===r.id?'القطاع الأساسي':'اختره أساسيًا'}</button><button onClick={()=>setAlternatives(a=>a.includes(r.id)?a.filter(x=>x!==r.id):a.length<2?[...a,r.id]:a)} disabled={primary===r.id||(!alternatives.includes(r.id)&&alternatives.length>=2)} aria-pressed={alternatives.includes(r.id)} className={alternatives.includes(r.id)?'chosen':''}>{alternatives.includes(r.id)?'بديل محدد':'إضافة كبديل'}</button></div></article>)}</div><p className="af-small">هذه قطاعات تشغيلية مقترحة. الامتدادات خارجها تحتاج موافقة منفصلة؛ القائمة الكاملة في دليل التقديم.</p></section><aside><div className="af-panel af-account"><span className="af-icon-circle"><Users size={24}/></span><h2>طلب واحد، محفوظ في حسابك</h2><strong>{user.name||'حسابك المسجل'}</strong><p>نربط إجاباتك بهذا الحساب لتستطيع المتابعة ومراجعة طلبك. ستستخدم الإدارة رقم الهاتف الذي أضفته للتواصل معك.</p><label className="af-consent"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>اطلعت على طريقة التقييم، وأوافق على حفظ إجاباتي وبيانات التواصل لمراجعة طلبي للعمل والتواصل معي بشأنه.</span></label><button className="af-btn primary full" onClick={()=>void create()} disabled={!canEdit||!primary||!consent||busy||!!contactError}>{busy?<LoaderCircle className="spin" size={19}/>:<ClipboardCheck size={19}/>} حفظ وبدء الطلب</button><small>لن يبدأ المؤقت إلا عند بدء المرحلة الأولى.</small></div><button className="af-side-help" onClick={()=>setGuide(true)}><CircleHelp size={19}/><span>ما الخدمات وشروط الدوام؟<small>راجع الدليل قبل أن تبدأ</small></span></button></aside></div></main>}

 {view==='flow'&&application&&<div className="af-flow"><aside className="af-rail"><div className="af-rail-heading"><span className="af-eyebrow">طلب الانضمام</span><strong>خطوة أقرب إلى الفريق</strong><p>{number(answered)} من ٦٠ إجابة مكتملة</p><div className="af-meter"><span style={{width:(answered/60*100)+'%'}}/></div></div><nav aria-label="مراحل الطلب">{stages.map((s,i)=>{const Icon=stageIcons[i],state=application.stages[s.id];return <button key={s.id} onClick={()=>go(i)} disabled={!state.startedAt&&i!==0&&!application.stages[stages[i-1].id].completedAt} className={(stageIndex===i?'active ':'')+(state.completedAt?'complete':'')} aria-current={stageIndex===i?'step':undefined}><span className="af-step-mark">{state.completedAt?<Check size={19}/>:<Icon size={19}/>}</span><span><b>{s.title}</b><small>{state.completedAt?'مكتملة':state.startedAt?'قيد الاستكمال':number(s.questionIds.length)+' سؤالًا · '+number(s.estimatedMinutes)+' دقائق'}</small></span></button>;})}</nav><div className="af-rail-help"><ShieldCheck size={23}/><strong>كل إجابة تحكي عنك</strong><p>اختر ما يعبر عنك. المعلومات الشخصية لا تزيد درجة المهارات أو تنقصها.</p></div><button className="af-text-button" onClick={async()=>{try{await save();setView('home');}catch{}}}>حفظ والعودة إلى البداية</button></aside><main id="af-main" className="af-question-main" ref={top} tabIndex={-1}><div className="af-mobile-progress"><span>المرحلة {number(stageIndex+1)} من ٥</span><span>{stage.title}</span><div className="af-meter"><span style={{width:(answered/60*100)+'%'}}/></div></div><div className="af-question-toolbar">{completedStages===5&&<button className="af-back-review" onClick={async()=>{try{await save();setView('review');window.scrollTo({top:0,behavior:'instant'});}catch{}}}>العودة إلى المراجعة</button>}<span className="af-breadcrumb">طلب الانضمام <span>/</span> {stage.title}</span><div className="af-save-status" aria-live="polite">{sync==='saving'?<LoaderCircle size={16} className="spin"/>:sync==='error'?<CircleHelp size={16}/>:<Cloud size={16}/>} {needsSignIn?'يلزم تسجيل الدخول للحفظ':sync==='saving'?'جارٍ الحفظ':sync==='error'?'تعذر الحفظ':sync==='pending'?'تغييرات قيد الحفظ':'محفوظ في حسابك'}</div></div>{errorPanel}
 {!stageState?.startedAt?<section className="af-stage-gate"><span className={'af-gate-icon color-'+stageIndex}>{(()=>{const Icon=stageIcons[stageIndex];return <Icon size={35}/>;})()}</span><span className="af-eyebrow">المرحلة {number(stageIndex+1)} من ٥</span><h1>{stage.title}</h1><p>{stage.description}</p><div className="af-gate-facts"><span><ClipboardCheck size={20}/>{number(stage.questionIds.length)} سؤالًا</span><span><Clock3 size={20}/>{stage.scored?number(stage.estimatedMinutes)+' دقائق محددة':'نحو '+number(stage.estimatedMinutes)+' دقائق'}</span><span><ShieldCheck size={20}/>{stage.scored?number(stage.weight)+'٪ من درجة المهارات':'لا تدخل في الدرجة'}</span></div>{stage.id==='company'&&<div className="af-callout"><BookOpen size={22}/><p>راجع الخدمات وحدود الوعود والعمولات في الدليل. مثال العمولة: صافي ١٠٠٬٠٠٠ × ٨٪ = ٨٬٠٠٠ ليرة جديدة.</p></div>}{stage.id==='schedule'&&<Policy compact/>}{stage.id==='final'&&<Policy compact/>}<p className="af-gate-note">{stage.scored?'عند البدء يستمر المؤقت حتى لو أغلقت الصفحة. عند انتهاء الوقت تُغلق المرحلة على الإجابات المحفوظة.':'يمكنك حفظ إجابات هذه المرحلة والعودة إليها، كما يمكنك تعديلها قبل إرسال الطلب.'}</p><button className="af-btn primary" onClick={()=>void stageAction('start')} disabled={!canEdit||busy||conflict}>{busy?<LoaderCircle className="spin" size={19}/>:<Play size={18}/>} ابدأ المرحلة</button></section>:<>
 <div className="af-stage-title"><div><span className="af-eyebrow">المرحلة {number(stageIndex+1)} / ٥</span><h1>{stage.title}</h1></div>{stage.scored?<div className={'af-timer '+(remaining!==null&&remaining<60&&!stageState.completedAt?'urgent':'')} aria-label="الوقت المتبقي"><Clock3 size={20}/><span>{stageState.completedAt?'المرحلة مغلقة':String(Math.floor((remaining??0)/60)).padStart(2,'0')+':'+String((remaining??0)%60).padStart(2,'0')}</span><small>{stageState.completedAt?'إجابات محفوظة':'الوقت المتبقي'}</small></div>:<span className="af-untimed"><Pause size={16}/> دون مؤقت إلزامي</span>}</div>
 {locked&&<div className="af-callout"><ShieldCheck size={20}/><p>أُغلقت إجابات هذه المرحلة {stageState?.expired?'بانتهاء الوقت':'بعد إتمامها'}. يمكنك استعراضها والانتقال للمرحلة التالية.</p></div>}
 <section className="af-question-card" key={q.id} aria-labelledby="af-question-title"><div className="af-question-meta"><span>سؤال {number(questionIndex+1)} من {number(stage.questionIds.length)}</span><span className="af-choice-hint">{q.type==='multi'?q.minSelections===q.maxSelections?'اختر '+number(q.minSelections??1)+' إجابات':'يمكن اختيار أكثر من إجابة':q.type==='availability'?'اختر الفترات المناسبة':'اختر إجابة واحدة'}</span></div><h2 id="af-question-title">{q.title}</h2>{q.hint&&<p className="af-question-hint">{q.hint}</p>}
 {q.type==='availability'?<div className="af-availability"><div className="af-hours"><CalendarDays size={24}/><span><strong>{number(hours(draft.q47))}</strong> ساعة متاحة أسبوعيًا</span><small>{hours(draft.q47)>48?'هذا توافر فقط؛ يعتمد العمل بحدود الجدول والراحة.':'الفترة الواحدة = ساعتان'}</small></div><div className="af-slots-table">{array(draft.q46).map(day=>{const grid=draft.q47&&!Array.isArray(draft.q47)?draft.q47:{};return <div className="af-slot-row" key={day}><b>{qMap.q46.options.find(o=>o.id===day)?.label}</b><div>{q.options.map(slot=>{const checked=grid[day]?.includes(slot.id)??false;return <label className={checked?'selected':''} key={slot.id}><input type="checkbox" checked={checked} onChange={()=>update(q.id,{...grid,[day]:checked?(grid[day]??[]).filter(s=>s!==slot.id):[...(grid[day]??[]),slot.id]})} disabled={!canEdit||locked||busy||conflict}/><span dir="ltr">{slot.label}</span>{checked&&<Check size={14}/>}</label>;})}</div><small>{number((grid[day]?.length??0)*2)} ساعات</small></div>;})}</div>{!array(draft.q46).length&&<p>اختر أيام العمل في السؤال السابق أولًا.</p>}</div>:<fieldset className="af-options" disabled={!canEdit||locked||busy||conflict}><legend className="sr-only">{q.title}</legend>{q.type==='salary'&&<p className="af-salary-reference">{q.variants?.[q.modeMap?.[array(draft.q45)[0]]??'flexible']?.label}</p>}{optionsFor(q,draft).map((o,i)=>{const checked=array(draft[q.id]).includes(o.id);return <label key={o.id} className={'af-option '+(checked?'selected':'')}><input type={q.type==='multi'?'checkbox':'radio'} name={q.id} value={o.id} checked={checked} onChange={()=>toggleOption(q,o.id)}/><span className={'af-option-control '+(q.type==='multi'?'square':'')}>{checked&&<Check size={14}/>}</span><span>{o.label}</span><span className="af-option-order" aria-hidden="true">{number(i+1)}</span></label>;})}</fieldset>}
 {q.stage==='schedule'&&(q.id==='q45'||q.id==='q54')&&<button className="af-inline-guide" onClick={()=>setGuide(true)}><FileText size={16}/> اقرأ سياسة الدوام والأجر والإجازات</button>}
 <div className="af-question-footer"><button className="af-btn secondary" disabled={questionIndex===0||busy} onClick={()=>{setQuestionIndex(i=>i-1);setError('');}}>السابق</button><span>{q.type==='multi'?'المحدد: '+number(array(draft[q.id]).length):locked?'للاطلاع فقط':answerValid(q,draft)?'إجابة محددة':'اختر للمتابعة'}</span><button className="af-btn primary" onClick={()=>void next()} disabled={!canEdit||busy||conflict||(!locked&&!answerValid(q,draft))}>{busy?<LoaderCircle size={18} className="spin"/>:null}{questionIndex<stage.questionIds.length-1?'التالي':stageIndex===4?'مراجعة الطلب':stageState?.completedAt?'المرحلة التالية':'حفظ وإنهاء المرحلة'}</button></div></section>
 <div className="af-question-navigation"><p>تنقل بين أسئلة هذه المرحلة</p><div>{stage.questionIds.map((id,i)=><button key={id} onClick={()=>{setQuestionIndex(i);setError('');}} className={(i===questionIndex?'current ':'')+(answerValid(qMap[id],draft)?'answered':'')} aria-label={'السؤال '+(i+1)+(answerValid(qMap[id],draft)?'، مكتمل':'، دون إجابة')} aria-current={i===questionIndex?'true':undefined}>{number(i+1)}</button>)}</div></div>
 {stageState.completedAt&&stageIndex<4&&<button className="af-btn secondary af-next-stage" onClick={()=>go(stageIndex+1)}>متابعة إلى {stages[stageIndex+1].title}</button>}
 </>}
 </main></div>}

 {view==='review'&&application&&<main id="af-main" className="af-review"><div className="af-section-title"><span className="af-eyebrow">{application.status==='submitted'?'نسخة من طلبك':'الخطوة الأخيرة'}</span><h1>{application.status==='submitted'?'تفاصيل الطلب المرسل':'كل شيء جاهز للمراجعة'}</h1><p>راجع إجاباتك والدوام والتوقعات. يمكنك تعديل المعلومات غير المقيمة قبل الإرسال.</p></div>{errorPanel}<div className="af-review-summary"><span><Users/><b>{application.fullName}</b><small>{application.phone?<bdi dir="ltr">{application.phone}</bdi>:'لم يُسجل رقم هاتف'}</small>{application.email&&<small dir="ltr">{application.email}</small>}</span><span><MapPin/><b>{regionName(application.primaryRegion)}</b><small>القطاع الأساسي{application.alternativeRegions.length?' · البدائل: '+application.alternativeRegions.map(regionName).join('، '):''}</small></span><span><CalendarDays/><b>{number(hours(draft.q47))} ساعة أسبوعيًا</b><small>توافر مقترح يحتاج اعتمادًا</small></span></div>{application.status==='draft'&&<section className="af-panel af-contact-panel" aria-labelledby="af-review-contact-title"><div className="af-contact-heading"><Phone size={22}/><div><h2 id="af-review-contact-title">راجع رقم التواصل</h2><p>يمكنك تعديل رقم الهاتف والبريد الاختياري قبل إرسال الطلب.</p></div></div><ContactFields id="review-contact" value={contact} onChange={updateContact} disabled={!canEdit||busy||conflict}/><p className="af-contact-save" aria-live="polite">{contactError?'أكمل بيانات التواصل الصحيحة قبل إرسال الطلب.':sync==='saving'?'جارٍ حفظ بياناتك':contactDirty.current?'تغييرات التواصل قيد الحفظ':'بيانات التواصل محفوظة مع طلبك'}</p></section>}<div className="af-review-sections">{stages.map((s,si)=><details key={s.id}><summary><span><span className="af-review-check"><Check size={18}/></span><b>{s.title}</b><small>{s.scored?'إجابات المرحلة مغلقة':number(s.questionIds.length)+' إجابات'}</small></span><ChevronDown size={20}/></summary><div>{s.questionIds.map((id,i)=><article key={id}><div><strong>{qMap[id].title}</strong><p>{answerText(qMap[id],draft)}</p></div>{!s.scored&&application.status!=='submitted'&&<button onClick={()=>go(si,i)}>تعديل</button>}</article>)}</div></details>)}</div><div className="af-review-bottom">{application.status==='draft'&&missingDetails.length>0&&<div className="af-callout"><CircleHelp size={20}/><div><p>تحتاج {number(missingDetails.length)} إجابات إلى الاستكمال بعد آخر تعديل.</p><button className="af-text-button" onClick={()=>{const item=missingDetails[0],si=stages.findIndex(s=>s.id===item.stage);go(si,stages[si].questionIds.indexOf(item.id));}}>استكمال الإجابة المطلوبة</button></div></div>}<div className="af-callout"><ShieldCheck size={21}/><p>درجة المهارات مبنية على المعرفة والمواقف فقط. الإرسال لا يعني قبولًا وظيفيًا؛ تُراجع الطلبات بشريًا، وتثبت شروط العمل في عرض مكتوب.</p></div>{application.status==='submitted'?<button className="af-btn secondary" onClick={()=>setView('success')}>العودة إلى تأكيد الاستلام</button>:<><label className="af-consent"><input type="checkbox" checked={array(draft.q60)[0]==='a'} onChange={e=>update('q60',[e.target.checked?'a':'b'])} disabled={!canEdit||busy||conflict}/><span>راجعت طلب الانضمام، وأؤكد أن إجاباتي تعبّر عني، وأرغب بإرساله للمراجعة.</span></label><div className="af-submit-actions"><button className="af-btn primary large" disabled={!canEdit||busy||conflict||array(draft.q60)[0]!=='a'||missingDetails.length>0||!!contactError} onClick={()=>void submit()}>{busy?<LoaderCircle className="spin" size={20}/>:<FileCheck2 size={20}/>} {busy?'جارٍ إرسال الطلب':'إرسال طلب الانضمام'}</button><button className="af-text-button" onClick={()=>setGuide(true)}>أحتاج إلى توضيح</button></div></>}</div></main>}

 {view==='success'&&application&&<main id="af-main" className="af-success"><span className="af-success-mark"><CheckCheck size={42}/></span><span className="af-eyebrow">خطوة جميلة نحو البداية</span><h1>وصل طلبك، {application.fullName.split(' ')[0]}</h1><p>تم حفظ طلبك وإجاباتك بنجاح. أصبح جاهزًا للمراجعة البشرية قبل اتخاذ قرار التوظيف.</p><div className="af-receipt"><span>رقم الطلب</span><strong dir="ltr">{application.confirmation}</strong><button aria-label="نسخ رقم الطلب" onClick={async()=>{try{await navigator.clipboard.writeText(application.confirmation??'');setCopied(true);}catch{setError('تعذر النسخ تلقائيًا. يمكنك تحديد رقم الطلب ونسخه.');}}}>{copied?<Check size={18}/>:<Copy size={18}/>} {copied?'تم النسخ':'نسخ'}</button></div>{errorPanel}{application.score&&<div className="af-result"><div><span>نتيجة المهارات</span><strong>{number(application.score.total)}<small>/ ١٠٠</small></strong><p>نتيجة استرشادية للمراجعة</p></div><div><p><span>معرفة الشركة</span><b>{number(application.score.company.points)} / ٣٠</b></p><p><span>المواقف الميدانية</span><b>{number(application.score.field.points)} / ٧٠</b></p><small>العمر والدراسة والدوام والراتب خارج الدرجة.</small></div></div>}<div className="af-submitted-contact"><Phone size={21}/><div><h2>رقم التواصل المسجل</h2>{application.phone?<><strong><span aria-hidden="true">{application.phoneCountry?phoneCountryFlag(application.phoneCountry):''}</span> <bdi dir="ltr">{application.phone}</bdi></strong><p>يمكن للإدارة التواصل معك عبر هذا الرقم بعد مراجعة طلبك.</p></>:<p>لم يُسجل رقم هاتف في هذا الطلب السابق.</p>}{application.email&&<p>البريد الإلكتروني: <bdi dir="ltr">{application.email}</bdi></p>}</div></div><div className="af-success-next"><h2>ماذا بعد؟</h2><p>تُراجع المهارات والتوافر ومناطق العمل معًا. ويُحدد أي موعد للمقابلة أو عرض عمل بعد المراجعة؛ هذه الصفحة تؤكد استلام الطلب فقط.</p></div><div className="af-success-actions">{canReview&&<a href={"/admin?application="+encodeURIComponent(application.id)} className="af-btn secondary"><ShieldCheck size={18}/> مراجعة الطلب في لوحة الإدارة</a>}<button className="af-btn primary" onClick={()=>setView('review')}><FileText size={18}/> عرض نسخة من إجاباتي</button><button className="af-btn secondary" onClick={()=>setView('home')}>العودة إلى البداية</button></div></main>}
 {activeTimer&&(view!=='flow'||stage.id!==activeTimer.id)&&application.status==='draft'&&<div className="af-active-timer"><Clock3 size={18}/><span>مؤقت {activeTimer.title} ما زال يعمل.</span><button onClick={resume}>متابعة المرحلة</button></div>}
 {guide&&<Guide onClose={()=>setGuide(false)}/>}<div className="sr-only" aria-live="polite">{view==='flow'?'المرحلة '+(stageIndex+1)+'، السؤال '+(questionIndex+1):''}{completedStages===5&&missingDetails.length===0?'، جميع المراحل مكتملة':''}</div></div>;
}
function LayersIcon(){return <ClipboardCheck/>;}
