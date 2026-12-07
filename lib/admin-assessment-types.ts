import type { AssessmentApplication, AssessmentScore, AssessmentStageId } from "./assessment-types";

// Client-safe response types only. The allowlist and answer key stay in the
// API's server module and are never imported by the review interface.
export type AdminAssessmentAccess = {
  canReview: boolean;
  reviewer: { name: string } | null;
  serverTime: string;
};

export type AdminAssessmentSummary = {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  phoneCountry: string | null;
  confirmation: string | null;
  submittedAt: string | null;
  primaryRegion: string;
  alternativeRegions: string[];
  score: AssessmentScore | null;
  weeklyHours: number;
  workModeLabel: string | null;
  salaryLabel: string | null;
  startLabel: string | null;
};

export type AdminAssessmentListResponse = {
  assessments: AdminAssessmentSummary[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
  serverTime: string;
};

export type AdminAssessmentQuestion = {
  id: string;
  stage: AssessmentStageId;
  type: string;
  title: string;
  selectedOptionIds: string[];
  selectedLabels: string[];
  options: { id: string; label: string; selected: boolean }[];
  grading: {
    isCorrect: boolean;
    correctOptionIds: string[];
    correctLabels: string[];
    rawPoints: number;
    earnedPoints: number;
  } | null;
};

export type AdminAssessmentDetailResponse = {
  application: AssessmentApplication;
  questions: AdminAssessmentQuestion[];
  contentMatchesCurrent: boolean;
  serverTime: string;
};
