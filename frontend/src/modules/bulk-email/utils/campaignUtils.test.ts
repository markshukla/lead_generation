import { describe, expect, it } from 'vitest';
import type { BulkEmailCoordinatorOption } from '@/modules/bulk-email/types';
import {
    BULK_EMAIL_FROM_AUTO,
    BULK_EMAIL_FROM_AUTO_LABEL,
    buildFromAccountOptions,
    isAutoFromSelection,
    isValidFromSelection,
    resolveDefaultFromAccountId,
    resolveMergePayload,
    resolveRecipientCoordinatorId,
} from '@/modules/bulk-email/utils/campaignUtils';

const coordinators: BulkEmailCoordinatorOption[] = [
    {
        id: 2,
        first_name: 'Rahul',
        last_name: 'Sharma',
        email: 'rahul@company.com',
        recruiter_name: 'Rahul Sharma',
        recruiter_email: 'rahul@company.com',
        label: 'Rahul Sharma (rahul@company.com)',
    },
    {
        id: 1,
        first_name: 'Dhiraj',
        last_name: 'Pandey',
        email: 'dp@gmail.com',
        recruiter_name: 'Dhiraj Pandey',
        recruiter_email: 'dp@gmail.com',
        label: 'Dhiraj Pandey (dp@gmail.com)',
    },
];

describe('bulk email sender options', () => {
    it('lists auto first followed by all coordinators', () => {
        const options = buildFromAccountOptions(coordinators);
        expect(options[0]).toEqual({
            id: BULK_EMAIL_FROM_AUTO,
            label: BULK_EMAIL_FROM_AUTO_LABEL,
        });
        expect(options).toHaveLength(3);
        expect(options.map((option) => option.label)).toEqual([
            BULK_EMAIL_FROM_AUTO_LABEL,
            'Rahul Sharma (rahul@company.com)',
            'Dhiraj Pandey (dp@gmail.com)',
        ]);
    });

    it('defaults to auto mode', () => {
        expect(resolveDefaultFromAccountId()).toBe(BULK_EMAIL_FROM_AUTO);
    });

    it('resolves auto merge payload', () => {
        expect(resolveMergePayload(BULK_EMAIL_FROM_AUTO)).toEqual({
            merge_mode: 'per_candidate',
            merge_coordinator_id: null,
        });
    });

    it('resolves manual merge payload', () => {
        expect(resolveMergePayload('1')).toEqual({
            merge_mode: 'selected_coordinator',
            merge_coordinator_id: 1,
        });
    });

    it('validates auto and manual selections', () => {
        const options = buildFromAccountOptions(coordinators);
        expect(isAutoFromSelection(BULK_EMAIL_FROM_AUTO)).toBe(true);
        expect(isValidFromSelection(BULK_EMAIL_FROM_AUTO, options)).toBe(true);
        expect(isValidFromSelection('1', options)).toBe(true);
        expect(isValidFromSelection('', options)).toBe(false);
        expect(isValidFromSelection('999', options)).toBe(false);
    });

    it('resolves recipient coordinator id from nested coordinator', () => {
        expect(
            resolveRecipientCoordinatorId({
                candidate_coordinator_id: null,
                candidate_coordinator: {
                    id: 2,
                    first_name: 'Rahul',
                    last_name: 'Sharma',
                    email: 'rahul@company.com',
                },
            }),
        ).toBe(2);
    });
});
