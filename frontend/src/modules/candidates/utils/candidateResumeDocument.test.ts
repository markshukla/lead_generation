import { describe, expect, it } from 'vitest';
import {
    candidateHasResumeFile,
    resolveCandidateResumeDocumentLinks,
} from '@/modules/candidates/utils/candidateResumeDocument';

describe('resolveCandidateResumeDocumentLinks', () => {
    it('returns resume-file route when has_resume=true and resume=null', () => {
        const links = resolveCandidateResumeDocumentLinks({
            id: 42,
            has_resume: true,
            resume: null,
        });
        expect(links).toEqual({
            href: '/candidates/candidates/42/resume-file/',
            savedHref: null,
            previewFetchHref: '/candidates/candidates/42/resume-file/',
        });
    });

    it('returns null links when has_resume=false and resume=null', () => {
        expect(
            resolveCandidateResumeDocumentLinks({
                id: 42,
                has_resume: false,
                resume: null,
            }),
        ).toEqual({
            href: null,
            savedHref: null,
            previewFetchHref: null,
        });
    });

    it('preserves direct resume URL as savedHref when present', () => {
        const presigned =
            'https://project.supabase.co/storage/v1/object/sign/lead-gen/resumes/a.pdf?token=abc';
        const links = resolveCandidateResumeDocumentLinks({
            id: 7,
            has_resume: true,
            resume: presigned,
        });
        expect(links.href).toBe('/candidates/candidates/7/resume-file/');
        expect(links.previewFetchHref).toBe('/candidates/candidates/7/resume-file/');
        expect(links.savedHref).toBe(presigned);
    });

    it('uses resume field when has_resume is omitted', () => {
        expect(candidateHasResumeFile({ id: 1, resume: 'resumes/foo.pdf' })).toBe(true);
        const links = resolveCandidateResumeDocumentLinks({
            id: 1,
            resume: 'resumes/foo.pdf',
        });
        expect(links.href).toBe('/candidates/candidates/1/resume-file/');
        expect(links.savedHref).toBe('resumes/foo.pdf');
    });

    it('returns null when id is missing despite has_resume', () => {
        expect(
            resolveCandidateResumeDocumentLinks({
                id: null,
                has_resume: true,
            }),
        ).toEqual({
            href: null,
            savedHref: null,
            previewFetchHref: null,
        });
    });
});
