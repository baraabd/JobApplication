import type { CandidateStatus } from "./domain";
import type { InsertCandidate } from "./server";

export function demoCandidates(ownerId: string, now: Date): InsertCandidate[] {
  const people: { name: string; city: string; experience: number; status: CandidateStatus; ratings: number[]; skills: string[]; summary: string }[] = [
    { name: "أحمد العتيبي", city: "الرياض", experience: 5, status: "shortlisted", ratings: [5, 5, 5, 5, 4], skills: ["مبيعات B2B", "حلول SaaS", "إدارة العملاء"], summary: "ملف تجريبي: خبرة في تطوير الأعمال وبيع الحلول الرقمية للشركات. يجيد فهم الاحتياج وتحويله إلى فرصة واضحة." },
    { name: "سارة القحطاني", city: "جدة", experience: 4, status: "interview", ratings: [5, 5, 4, 4, 5], skills: ["التفاوض", "العروض التقديمية", "CRM"], summary: "ملف تجريبي: متخصصة في بناء علاقات العملاء وعرض الخدمات البرمجية. تتميز بالمتابعة المهنية ووضوح التواصل." },
    { name: "محمد الدوسري", city: "الدمام", experience: 3, status: "shortlisted", ratings: [4, 5, 4, 4, 5], skills: ["الزيارات الميدانية", "اكتشاف الفرص", "التفاوض"], summary: "ملف تجريبي: مندوب ميداني منظم، يربط الزيارات بأهداف محددة ويوثق المخرجات والخطوات التالية." },
    { name: "نورة الحربي", city: "الرياض", experience: 3, status: "review", ratings: [4, 4, 4, 4, 5], skills: ["تطوير الأعمال", "المتابعة", "خدمة العملاء"], summary: "ملف تجريبي: خبرة في المتابعة التجارية وبناء عروض تركز على قيمة المنتج للعميل، مع التزام مهني واضح." },
    { name: "خالد الزهراني", city: "جدة", experience: 2, status: "review", ratings: [4, 4, 4, 4, 4], skills: ["المبيعات", "تنظيم المواعيد", "إدارة الوقت"], summary: "ملف تجريبي: يتعامل مع الاعتراضات بهدوء ولديه أساس جيد في تخطيط العمل الميداني وتحليل النتائج." },
    { name: "ريم الشمري", city: "الدمام", experience: 1, status: "new", ratings: [], skills: ["التواصل", "التعلم السريع", "العروض التقديمية"], summary: "ملف تجريبي: مهتمة بمبيعات البرمجيات، لديها أمثلة عملية من الدراسة والتطوع. لم يكتمل تقييمها بعد." },
  ];
  const criterionIds = ["discovery", "communication", "negotiation", "organization", "integrity"];
  return people.map((person, index) => ({
    id: crypto.randomUUID(), ownerId, fullName: person.name, city: person.city, phone: `+0000000000${index + 1}`,
    email: `candidate${index + 1}@example.com`, experience: person.experience, availability: index === 1 ? "خلال أسبوعين" : "متاح فورًا",
    education: "بيانات توضيحية", summary: person.summary, skills: person.skills,
    answers: {
      q01: "أحدد القطاعات المناسبة للخدمة، وأبني قائمة من مصادر مهنية متاحة، ثم أرتب العملاء حسب وضوح الاحتياج وإمكان الوصول إلى صاحب القرار.",
      q04: "أسأل عن المشكلة التجارية والمستخدمين والإجراءات الحالية والهدف المتوقع، ثم الميزانية والمدة ومن يشارك في اتخاذ القرار.",
      q08: "أستوضح عناصر المقارنة ونطاق العمل والدعم، وأوضح القيمة المتعلقة باحتياج العميل، وأرجع لصاحب الصلاحية لأي تعديل في العرض.",
    },
    scores: Object.fromEntries(person.ratings.map((score, scoreIndex) => [criterionIds[scoreIndex], score])), status: person.status,
    isDemo: true, demoKey: `sample-${index + 1}`, createdAt: new Date(now.getTime() - (index + 1) * 86400000).toISOString(),
    interviewAt: person.status === "interview" ? new Date(now.getTime() + 2 * 86400000).toISOString() : null,
    interviewType: person.status === "interview" ? "مقابلة عبر الفيديو" : null,
    interviewNotes: person.status === "interview" ? "موعد تجريبي لتجربة جدول المقابلات؛ لا تُرسل أي دعوات." : null,
  }));
}
