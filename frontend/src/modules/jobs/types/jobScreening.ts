/** Mirrors planned backend: job-scoped screening Q&A per candidate. */

export type JobScreeningQuestion = {
    /** Server id when persisted; client-generated string until save */
    id: number | string;
    question: string;
    answer: string;
    rating: number | null;
    remarks: string;
    stage: string;
};

export type InterviewDetailPayload = {
    id: number | null;
    interview_round: string;
    interview_status: string;
    /** Stored in backend `interview_qna.candidate_answer` JSONB. */
    candidate_answer: JobScreeningQuestion[];
    /** Canonical `Candidate.status` after save (API may omit). */
    candidate_status?: string;
};

export type ScreeningOverviewRow = {
    candidate_id: number;
    candidate_name: string;
    candidate_email: string | null;
    /** Canonical recruitment status from `Candidate.status` when API provides it. */
    candidate_status?: string;
    interview_detail: InterviewDetailPayload | null;
    questions: JobScreeningQuestion[];
};
