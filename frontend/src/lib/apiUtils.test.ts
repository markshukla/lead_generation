import { describe, expect, it } from 'vitest';
import {
    DocumentFetchError,
    getDocumentPreviewErrorMessage,
    unwrapApiResponse,
} from '@/lib/apiUtils';

describe('unwrapApiResponse', () => {
    it('accepts success envelope with null data for void DELETE responses', () => {
        expect(unwrapApiResponse<null>({ success: true, data: null })).toBeNull();
    });

    it('still unwraps non-null success envelopes', () => {
        expect(unwrapApiResponse<{ id: number }>({ success: true, data: { id: 1 } })).toEqual({ id: 1 });
    });

    it('throws when legacy flat payload is null', () => {
        expect(() => unwrapApiResponse<null>(null)).toThrow('Invalid API response format.');
    });
});

describe('getDocumentPreviewErrorMessage', () => {
    const resource = { resourceName: 'job description' };

    it('maps 401 to sign-in prompt', () => {
        expect(
            getDocumentPreviewErrorMessage(new DocumentFetchError('', 401), resource),
        ).toBe('Please sign in again.');
    });

    it('maps 403 to permission message with resource label', () => {
        expect(
            getDocumentPreviewErrorMessage(new DocumentFetchError('', 403), resource),
        ).toBe("You don't have permission to view this job description.");
    });

    it('uses backend message for 404 when present', () => {
        const data = {
            success: false,
            error: {
                code: 'NOT_FOUND',
                message: 'Job description file no longer exists in storage.',
            },
        };
        expect(
            getDocumentPreviewErrorMessage(new DocumentFetchError('', 404, data), resource),
        ).toBe('Job description file no longer exists in storage.');
    });

    it('maps 500 to retry message with resource label', () => {
        expect(
            getDocumentPreviewErrorMessage(new DocumentFetchError('', 500), resource),
        ).toBe('Unable to open the job description. Please try again later.');
    });

    it('maps network failures to connection message', () => {
        expect(getDocumentPreviewErrorMessage(new TypeError('Failed to fetch'), resource)).toBe(
            'Unable to connect to the server.',
        );
    });

    it('prefers backend envelope message for other statuses when available', () => {
        const data = {
            success: false,
            error: { code: 'BAD_REQUEST', message: 'Invalid file reference.' },
        };
        expect(
            getDocumentPreviewErrorMessage(new DocumentFetchError('', 400, data), resource),
        ).toBe('Invalid file reference.');
    });
});
