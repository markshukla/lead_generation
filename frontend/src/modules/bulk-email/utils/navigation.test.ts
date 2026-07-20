import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    clearActiveBulkEmailBatchId,
    loadActiveBulkEmailBatchId,
    loadInitialRecipients,
    storeActiveBulkEmailBatchId,
    storeBulkEmailRecipients,
} from '@/modules/bulk-email/utils/navigation';

const ACTIVE_BATCH_KEY = 'bulk-email-active-batch-id';

function createLocalStorageMock() {
    const store = new Map<string, string>();
    return {
        getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
        setItem: (key: string, value: string) => {
            store.set(key, value);
        },
        removeItem: (key: string) => {
            store.delete(key);
        },
        clear: () => {
            store.clear();
        },
    };
}

describe('bulk email active batch persistence', () => {
    beforeEach(() => {
        vi.stubGlobal('localStorage', createLocalStorageMock());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('stores and loads the active batch id', () => {
        storeActiveBulkEmailBatchId(42);
        expect(loadActiveBulkEmailBatchId()).toBe(42);
    });

    it('clears the active batch id', () => {
        storeActiveBulkEmailBatchId(42);
        clearActiveBulkEmailBatchId();
        expect(loadActiveBulkEmailBatchId()).toBeNull();
    });

    it('returns null for invalid stored values', () => {
        window.localStorage.setItem(ACTIVE_BATCH_KEY, 'not-a-number');
        expect(loadActiveBulkEmailBatchId()).toBeNull();
    });
});

describe('loadInitialRecipients', () => {
    const RECIPIENTS_KEY = 'bulk-email-campaign-recipients';

    beforeEach(() => {
        vi.stubGlobal('sessionStorage', createLocalStorageMock());
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('hydrates stored navigation payloads into bulk email recipients', () => {
        storeBulkEmailRecipients([
            {
                id: 1,
                full_name: 'Ada Lovelace',
                primary_email: 'ada@example.com',
                status: 'Shortlisted',
            },
        ]);
        const recipients = loadInitialRecipients();
        expect(recipients).toHaveLength(1);
        expect(recipients[0]?.full_name).toBe('Ada Lovelace');
        expect(recipients[0]?.status).toBe('ready');
        expect(window.sessionStorage.getItem(RECIPIENTS_KEY)).toBeTruthy();
    });
});
