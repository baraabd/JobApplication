export type AssessmentStageId = "company" | "profile" | "field" | "schedule" | "final";
export type AvailabilityAnswer = Record<string, string[]>;
export type AssessmentAnswer = string[] | AvailabilityAnswer;
export type AssessmentAnswers = Record<string, AssessmentAnswer>;

export type AssessmentStageState = {
  startedAt: string | null;
  deadlineAt: string | null;
  completedAt: string | null;
  expired: boolean;
};

export type AssessmentScore = {
  company: { correct: number; total: number; points: number; weight: number };
  field: { correct: number; total: number; points: number; weight: number };
  total: number;
  recommendation: "interview" | "review" | "training";
};

export type AssessmentApplication = {
  id: string;
  version: number;
  status: "draft" | "submitted";
  fullName: string;
  // Applicant-provided contact details; account identity is kept separately.
  email: string;
  phone: string | null;
  phoneCountry: string | null;
  answers: AssessmentAnswers;
  primaryRegion: string;
  alternativeRegions: string[];
  stages: Record<AssessmentStageId, AssessmentStageState>;
  confirmation: string | null;
  submittedAt: string | null;
  score: AssessmentScore | null;
  weeklyHours: number;
  createdAt: string;
  updatedAt: string;
  consentAt: string;
  contentVersion: string;
};

export type AssessmentResponse = {
  application: AssessmentApplication | null;
  user: { name: string; email: string };
  countryHint?: { country: string; source: "network" | "default" };
  serverTime: string;
};
