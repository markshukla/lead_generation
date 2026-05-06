/**
 * Bulk import: one backend `bulk-parse-resume` call, review in AddCandidateModal, then incremental draft saves and resume bulk upload.
 */
export { BulkImportModal } from './BulkImportModal';
export { parseResumesBatched, mapBulkParseRowsToQueueItems } from './parseResumeBatched';
export { commitBulkImport, rowsFromVerified } from './commitBulkImport';
export type {
    BulkQueueItem,
    BulkImportFinishSummary,
    CommitFailure,
    CommitSummary,
    CommitRow,
    PerIndexDecision,
} from './bulkImportTypes';
