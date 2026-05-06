import type { CreateCandidatePayload, ResumeAutofillResult } from '@/modules/candidates/services/candidateService';

export type BulkQueueItem = {
    id: string;
    file: File;
    /** Populated after parse */
    autofill: ResumeAutofillResult | null;
    parseError: string | null;
};

export type PerIndexDecision =
    | { kind: 'pending' }
    | { kind: 'skipped' }
    | { kind: 'verified'; form: CreateCandidatePayload; offerLetterFile: File | null; resumeFile: File };

export type CommitRow = {
    form: CreateCandidatePayload;
    resume: File;
    offerLetter: File | null;
};

export type CommitFailure = {
    index: number;
    fileName: string;
    message: string;
    form: CreateCandidatePayload;
    resume: File;
    offerLetter: File | null;
};

export type CommitSummary = {
    created: { index: number; fileName: string }[];
    failed: CommitFailure[];
};

/** End of bulk import after incremental draft saves + resume bulk upload API. */
export type BulkImportFinishSummary = {
    completedCandidates: number;
    resumeBulkUploadError?: string;
    /** Ids to retry when resume bulk upload failed (drafts remain in DB). */
    pendingResumeBulkUploadIds?: number[];
};
