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
    /** Who ran this round (a team member's name or free text). */
    interviewer_name?: string;
    /** When this round was last saved (ISO timestamp). */
    updated_at?: string | null;
};

export type ScreeningOverviewRow = {
    candidate_id: number;
    candidate_name: string;
    candidate_email: string | null;
    candidate_phone?: string | null;
    /** Same value as the "Updated" column on the shortlisted candidates page (ISO timestamp). */
    candidate_updated_at?: string | null;
    /** Canonical recruitment status from `Candidate.status` when API provides it. */
    candidate_status?: string;
    current_title?: string | null;
    years_of_experience?: number | string | null;
    expected_ctc?: number | string | null;
    expected_salary?: number | string | null;
    expected_joining?: string | null;
    expected_joining_date?: string | null;
    current_ctc?: number | string | null;
    notice_period?: string | null;
    current_designation?: string | null;
    current_location?: string | null;
    /** Newest saved round (kept for callers that only need one). */
    interview_detail: InterviewDetailPayload | null;
    questions: JobScreeningQuestion[];
    /** Every saved round for this candidate and job, newest first. */
    interviews?: InterviewDetailPayload[];
};
