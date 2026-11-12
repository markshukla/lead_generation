import { API_ROUTES } from '@/services/apiRoutes';

export type CandidateResumeDocumentInput = {
    id: string | number | null | undefined;
    has_resume?: boolean;
    resume?: string | null;
};

export type CandidateResumeDocumentLinks = {
    href: string | null;
    savedHref: string | null;
    previewFetchHref: string | null;
};

/** Whether the API indicates a stored resume (list may omit presigned `resume`). */
export function candidateHasResumeFile(input: CandidateResumeDocumentInput): boolean {
    return Boolean(input.has_resume || input.resume);
}

/**
 * DocumentOpenButton props for candidate resumes.
 * List API sets `resume` to null but `has_resume` true — use authenticated `resume-file` route.
 */
export function resolveCandidateResumeDocumentLinks(
    input: CandidateResumeDocumentInput,
): CandidateResumeDocumentLinks {
    if (!candidateHasResumeFile(input)) {
        return { href: null, savedHref: null, previewFetchHref: null };
    }
    const { id } = input;
    if (id === null || id === undefined || id === '') {
        return { href: null, savedHref: null, previewFetchHref: null };
    }

    const resumeFileHref = API_ROUTES.candidates.resumeFile(id);
    return {
        href: resumeFileHref,
        savedHref: input.resume ?? null,
        previewFetchHref: resumeFileHref,
    };
}
