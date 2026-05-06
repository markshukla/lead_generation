import {
    candidateService,
    resumeAutofillResultFromApiPayload,
    type BulkParseResumeResultRow,
} from '@/modules/candidates/services/candidateService';
import { getApiError } from '@/lib/apiUtils';
import type { BulkQueueItem } from './bulkImportTypes';

function makeId() {
    return typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `bulk-${Date.now()}-${Math.random()}`;
}

/**
 * Map `bulk-parse-resume` API rows to UI queue items, aligned by `index` with the original `files` array.
 * Exported for unit tests and any caller that has raw API rows.
 */
export function mapBulkParseRowsToQueueItems(files: File[], rows: BulkParseResumeResultRow[]): BulkQueueItem[] {
    const byIndex = new Map(rows.map((r) => [r.index, r] as [number, BulkParseResumeResultRow]));
    return files.map((file, i) => {
        const id = makeId();
        const row = byIndex.get(i);
        if (!row) {
            return {
                id,
                file,
                autofill: null,
                parseError: 'No parse result returned for this file.',
            };
        }
        if (!row.ok) {
            return {
                id,
                file,
                autofill: null,
                parseError: row.error?.message?.trim() || 'Parse failed for this file.',
            };
        }
        return {
            id,
            file,
            autofill: resumeAutofillResultFromApiPayload({
                fields: row.fields,
                warnings: row.warnings,
                confidence: row.confidence,
                source: row.source,
            }),
            parseError: null,
        };
    });
}

type ParseBatchedOptions = {
    /** Fired with done/total; single round-trip: typically 0 then total. */
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
};

/**
 * Runs bulk parse via `POST .../bulk-parse-resume/` (one multipart request, repeated `resumes` parts).
 * Falls back to a per-item error if the whole request fails (network/validation).
 */
export async function parseResumesBatched(files: File[], options: ParseBatchedOptions = {}): Promise<BulkQueueItem[]> {
    const total = files.length;
    if (total === 0) return [];
    const { onProgress, signal } = options;

    onProgress?.(0, total);
    try {
        const rows = await candidateService.parseResumesBulk(files, { signal });
        onProgress?.(total, total);
        return mapBulkParseRowsToQueueItems(files, rows);
    } catch (e: unknown) {
        onProgress?.(total, total);
        const msg = getApiError(e) || 'Bulk parse request failed. You can try again or fill each form manually.';
        return files.map((file) => ({
            id: makeId(),
            file,
            autofill: null,
            parseError: msg,
        }));
    }
}
