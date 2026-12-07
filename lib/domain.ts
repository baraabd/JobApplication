export const CRITERION_IDS = ["discovery", "communication", "negotiation", "organization", "integrity"] as const;
export type CriterionId = typeof CRITERION_IDS[number];
export type Criterion = { id: string; name: string; description: string; weight: number };
export const DEFAULT_CRITERIA: Criterion[] = [
  { id: "discovery", name: "فهم احتياج العميل", description: "اكتشاف الفرص وطرح الأسئلة والتحقق من ملاءمة الحل البرمجي.", weight: 20 },
  { id: "communication", name: "التواصل وعرض الحل", description: "الاستماع وشرح قيمة الخدمات البرمجية بلغة واضحة.", weight: 20 },
  { id: "negotiation", name: "التفاوض والمتابعة", description: "معالجة الاعتراضات والمتابعة باحترام وتحديد الخطوة التالية.", weight: 20 },
  { id: "organization", name: "التنظيم والعمل الميداني", description: "تخطيط الزيارات وإدارة الوقت وقراءة مؤشرات الأداء.", weight: 20 },
  { id: "integrity", name: "المهنية والأمانة", description: "توثيق العمل وحماية بيانات العملاء والالتزام بالوعود المعتمدة.", weight: 20 },
];
export const STATUS_LABELS = { new: "طلب جديد", review: "قيد التقييم", shortlisted: "القائمة المختصرة", interview: "مقابلة مجدولة", hired: "تم الاختيار", rejected: "غير مختار" } as const;
export type CandidateStatus = keyof typeof STATUS_LABELS;
export type Note = { id: string; text: string; createdAt: string };
export type Candidate = {
  id: string; fullName: string; city: string; phone: string; email: string; experience: number;
  availability: string; education?: string; summary: string; skills: string[];
  answers: Record<string, string>; scores: Record<string, number>; score: number | null;
  status: CandidateStatus; isDemo: boolean; createdAt: string; updatedAt: string; version: number;
  interviewAt: string | null; interviewType: string | null; interviewNotes: string | null; notes: Note[];
};
export type Question = { id: string; criterionId: CriterionId; text: string; hint: string };
export const QUESTIONS: Question[] = [
  { id: "q01", criterionId: "discovery", text: "عُيّنت في منطقة جديدة: كيف ستختار أول 20 عميلًا محتملًا لخدمات الفورانس؟", hint: "تعريف العميل المناسب، ومصادر موثوقة، وأسباب واضحة لترتيب الأولويات." },
  { id: "q02", criterionId: "organization", text: "لديك ثماني زيارات ميدانية في يوم واحد. كيف تخطط للمسار والوقت وتتعامل مع تأخر موعد؟", hint: "مراعاة الموقع والأولوية، وتأكيد المواعيد، والوقت الاحتياطي وخطة التعديل." },
  { id: "q03", criterionId: "organization", text: "انتهى أسبوع كامل دون حجز أي اجتماع. كيف تحلل ما حدث وتغيّر خطة الأسبوع التالي؟", hint: "مراجعة بيانات التواصل واختبار تحسين محدد، لا إلقاء اللوم." },
  { id: "q04", criterionId: "discovery", text: "قال عميل: أحتاج إلى تطبيق. ما الأسئلة التي ستطرحها قبل اقتراح الحل أو السعر؟", hint: "الهدف والمستخدمون والمشكلة الحالية والميزانية والإطار الزمني وآلية اتخاذ القرار." },
  { id: "q05", criterionId: "communication", text: "كيف تشرح لعميل غير تقني الفرق بين الموقع التعريفي والمتجر الإلكتروني ونظام إدارة العملاء؟", hint: "شرح مبسط بأمثلة مرتبطة بأعمال العميل ودون مبالغة تقنية." },
  { id: "q06", criterionId: "discovery", text: "كيف تتأكد من أن الحل مناسب لاحتياج العميل وأن الفريق التقني يستطيع تنفيذه؟", hint: "تلخيص الاحتياجات، وتأكيدها مع العميل، والرجوع إلى الفريق قبل اعتماد النطاق." },
  { id: "q07", criterionId: "communication", text: "قدّم خلال 60 ثانية شركة الفورانس لعميل محتمل، ثم اقترح الخطوة التالية المناسبة.", hint: "قيمة واضحة ومحددة، وربط بالخدمة المطلوبة، ودعوة عملية لاجتماع استكشافي." },
  { id: "q08", criterionId: "negotiation", text: "قال العميل إن سعرنا أعلى من المنافس. كيف تدير الحوار دون تقديم خصم غير معتمد؟", hint: "فهم المقارنة والنطاق، وتوضيح القيمة، واحترام صلاحيات التسعير." },
  { id: "q09", criterionId: "negotiation", text: "اذكر موقفًا واجهت فيه رفضًا، في عمل أو دراسة أو تطوع. ماذا فعلت وما النتيجة وما الذي تعلمته؟", hint: "موقف محدد، ودور المرشح، والإجراء، والنتيجة؛ لا يشترط وجود خبرة وظيفية سابقة." },
  { id: "q10", criterionId: "integrity", text: "ما المعلومات المهنية التي تسجلها في نظام CRM بعد الزيارة؟ وكيف تضمن دقتها؟", hint: "الاحتياج، وصاحب القرار، والموافقات، والخطوة التالية وتاريخها؛ دون بيانات شخصية غير لازمة." },
  { id: "q11", criterionId: "negotiation", text: "اكتب رسالة متابعة قصيرة لعميل لم يرد بعد ثلاثة أيام من إرسال عرض مبدئي.", hint: "سياق واضح وقيمة مختصرة وخطوة تالية واحترام رغبة العميل في عدم التواصل." },
  { id: "q12", criterionId: "organization", text: "أجريت 40 اتصالًا نتج عنها 10 اجتماعات وعرضا سعر. كيف تقرأ النتائج وما الذي ستطوره؟", hint: "التحويل إلى اجتماع 25%، ومن اجتماع إلى عرض 20%؛ ثم فرضية تحسين قابلة للاختبار." },
  { id: "q13", criterionId: "integrity", text: "يريد عميل التزامًا بموعد تقني لم يؤكده فريق التطوير. ماذا تقول وماذا تفعل؟", hint: "لا تعد بما لم يُعتمد؛ وثّق الطلب ونسّق مع الفريق وحدد موعدًا واضحًا للرد." },
  { id: "q14", criterionId: "integrity", text: "طلب منك عميل إرسال بيانات حساسة إلى حسابك الشخصي لتسريع العمل. كيف تتصرف؟", hint: "استخدام القنوات المعتمدة، وتقليل البيانات، وطلب الدعم عند عدم وضوح الإجراء." },
  { id: "q15", criterionId: "communication", text: "صف ملاحظة تلقيتها على أسلوب تواصلك. كيف طبقتها وكيف عرفت أن أداءك تحسّن؟", hint: "دليل عملي على الاستماع وتقبل الملاحظات وتغيير السلوك وقياس النتيجة." },
];
export const RATING_RUBRIC = [
  { value: 1, label: "دليل غير كافٍ", description: "لم يقدم خطوات ملائمة أو مثالًا يمكن تقييمه." },
  { value: 2, label: "يحتاج تطويرًا", description: "إجابة جزئية مع فجوات أساسية أو حاجة إلى توجيه متكرر." },
  { value: 3, label: "يحقق المتوقع", description: "إجابة عملية واضحة تغطي أساسيات الموقف." },
  { value: 4, label: "قوي", description: "خطوات مترابطة مع مثال محدد ومراعاة المخاطر والمتابعة." },
  { value: 5, label: "متميز", description: "دليل متكامل ونتائج واضحة وتبرير البدائل والتعلم من التجربة." },
] as const;
export function calculateScore(scores: Record<string, number>, criteria: Criterion[] = DEFAULT_CRITERIA): number | null {
  if (criteria.length !== CRITERION_IDS.length || new Set(criteria.map(c => c.id)).size !== CRITERION_IDS.length) return null;
  if (!CRITERION_IDS.every(id => criteria.some(c => c.id === id))) return null;
  if (criteria.some(c => !Number.isFinite(c.weight) || c.weight <= 0)) return null;
  if (Math.abs(criteria.reduce((sum, c) => sum + c.weight, 0) - 100) > 0.001) return null;
  if (criteria.some(c => !Number.isInteger(scores[c.id]) || scores[c.id] < 1 || scores[c.id] > 5)) return null;
  return Math.round(criteria.reduce((total, c) => total + c.weight * scores[c.id] / 5, 0) * 10) / 10;
}
export function csvCell(value: unknown): string {
  let cell = value === null || value === undefined ? "" : String(value);
  if (/^[\s\uFEFF]*[=+\-@]/u.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}
