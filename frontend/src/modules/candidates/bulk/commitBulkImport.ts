import { candidateService, type CreateCandidatePayload } from '@/modules/candidates/services/candidateService';
import { getApiError } from '@/lib/apiUtils';
import type { CommitRow, CommitSummary, CommitFailure } from './bulkImportTypes';

/**
 * Sequentially create candidates (MVP: reuses single-create API; failures collected for retry).
 */
export async function commitBulkImport(
    rows: CommitRow[],
    options: { onRowDone?: (index: number, total: number) => void } = {},
): Promise<CommitSummary> {
    const created: { index: number; fileName: string }[] = [];
    const failed: CommitFailure[] = [];
    const total = rows.length;
    for (let index = 0; index < rows.length; index++) {
        const row = rows[index]!;
        try {
            await candidateService.createCandidate(row.form, {
                resume: row.resume,
                offer_letter: row.offerLetter ?? undefined,
            });
            created.push({ index, fileName: row.resume.name || `candidate-${index + 1}` });
        } catch (e: unknown) {
            failed.push({
                index,
                fileName: row.resume.name || `candidate-${index + 1}`,
                message: getApiError(e) || 'Failed to create candidate',
                form: row.form,
                resume: row.resume,
                offerLetter: row.offerLetter,
            });
        } finally {
            options.onRowDone?.(index + 1, total);
        }
    }
    return { created, failed };
}

export function rowsFromVerified(
    list: { form: CreateCandidatePayload; resumeFile: File; offerLetterFile: File | null }[],
): CommitRow[] {
    return list.map((r) => ({
        form: r.form,
        resume: r.resumeFile,
        offerLetter: r.offerLetterFile,
    }));
}
