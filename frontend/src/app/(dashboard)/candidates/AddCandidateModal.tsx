'use client';

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Upload, Loader2, ChevronLeft } from 'lucide-react';
import { AddCandidateFormBody } from '@/modules/candidates/components/AddCandidate/AddCandidateFormBody';
import { AddCandidateFormFooter } from '@/modules/candidates/components/AddCandidate/AddCandidateFormFooter';
import { AddCandidateFormHeader } from '@/modules/candidates/components/AddCandidate/AddCandidateFormHeader';
import { useAddCandidateChipInputs } from '@/modules/candidates/components/AddCandidate/useAddCandidateChipInputs';
import { ResumeAutofillBanners } from '@/modules/candidates/components/ResumeAutofillBanners';
import { ResumePreviewPane } from '@/modules/candidates/components/ResumePreviewPane';
import { useResumeAutofill, type ResumeFlowDiagnostics } from '@/modules/candidates/hooks/useResumeAutofill';
import { useResumeInlinePreview } from '@/modules/candidates/hooks/useResumeInlinePreview';
import {
    candidateService,
    Candidate,
    CreateCandidatePayload,
    type CandidateJobLinkWrite,
    type CandidateCreateUploadError,
} from '@/modules/candidates/services/candidateService';
import { extractValidationFieldErrors, getApiError, isAbortError, isStorageConfigurationApiError } from '@/lib/apiUtils';
import {
    isValidEmail,
    validateCandidateForm,
} from '@/modules/candidates/validation/candidateValidation';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';
import { openDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';
import { cn } from '@/lib/utils';
import { jobsService, type Job } from '@/modules/jobs/services/jobsService';
import { companiesService } from '@/modules/companies/services/companiesService';
import { getJobOwnerDisplay } from '@/modules/jobs/jobOwnerDisplay';
import type { JobOwner } from '@/modules/jobs/services/jobsService';
import {
    BulkJobLinkSelectors,
} from '@/modules/candidates/bulk/BulkJobLinkSelectors';
import {
    MultiJobLinkSelectors,
    createJobLinkRowId,
    createEmptyJobLinkRow,
    type JobLinkRow,
} from '@/modules/candidates/components/MultiJobLinkSelectors';
import { buildLeadOptionsFromJobs, jobsForLeadId, mergeJobsByLead } from '@/modules/candidates/jobLinkUtils';
import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';
import { ResumeUploadCard } from '@/modules/candidates/components/ResumeUploadCard';
import {
    isGenericResumeTooLargeApiMessage,
    resolveResumeUploadErrorMessage,
    validateResumeFileSize,
} from '@/modules/candidates/utils/resumeUploadValidation';
import type { ResumeUploadLimits } from '@/services/uploadConfigService';

// ─── Add Candidate Modal ─────────────────────────────────────────────────────

function collectCandidateJobLinks(rows: JobLinkRow[]): CandidateJobLinkWrite[] {
    const links: CandidateJobLinkWrite[] = [];
    const seen = new Set<number>();
    for (const row of rows) {
        if (row.jobId === '') continue;
        const jobId = Number(row.jobId);
        if (!Number.isFinite(jobId) || seen.has(jobId)) continue;
        seen.add(jobId);
        links.push({
            job_description_id: jobId,
            candidate_coordinator_id:
                row.coordinatorId === '' || row.coordinatorId == null ? null : Number(row.coordinatorId),
        });
    }
    return links;
}

function buildJobLinkPayload(
    rows: JobLinkRow[],
    options: { isEdit: boolean; shouldSyncLinks: boolean },
): Pick<CreateCandidatePayload, 'candidate_job_links'> | Record<string, never> {
    if (!options.shouldSyncLinks) return {};
    const links = collectCandidateJobLinks(rows);
    if (links.length > 0) return { candidate_job_links: links };
    if (options.isEdit) return { candidate_job_links: [] };
    return {};
}

const SHOW_RESUME_FLOW_DIAGNOSTICS = process.env.NEXT_PUBLIC_SHOW_RESUME_FLOW_DIAGNOSTICS === 'true';

export type AddCandidateBulkContext = {
    stepKey: string;
    indexLabel: string;
    initialForm: CreateCandidatePayload;
    fixedResumeFile: File;
    parseInfoMessage: string | null;
    parseErrorBanner: string | null;
    showBack: boolean;
    isLast: boolean;
    priorVerifiedLowerEmails: string[];
    /** When set, the next save updates this draft instead of creating a new row. */
    savedCandidateId?: number | null;
    /**
     * Session defaults + job catalog for linking after each verified save (not applied during parsing).
     * Per-step selections reset from sessionDefaults when stepKey changes.
     */
    bulkJobLink?: {
        availableJobs: Job[];
        sessionDefaults: { leadId: number | null; jobDescriptionId: number | null };
    };
    onCancel: () => void;
    onBack: () => void;
    onSkip: () => void;
    onSaveAndNext: (p: {
        form: CreateCandidatePayload;
        resumeFile: File;
        offerLetterFile: File | null;
        /** Create CandidateJobCorelation after candidate write when provided */
        jobDescriptionId?: number;
    }) => Promise<void>;
};

export function AddCandidateModal({
    onClose,
    onSuccess,
    initialData,
    bulkContext,
}: {
    onClose: () => void;
    onSuccess: (c: Candidate, isEdit?: boolean) => void;
    initialData?: Candidate;
    bulkContext?: AddCandidateBulkContext;
}) {
    const { data: resumeUploadLimits } = useResumeUploadLimits();
    const [form, setForm] = useState<CreateCandidatePayload>(buildCandidateForm(initialData));
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [offerLetterFile, setOfferLetterFile] = useState<File | null>(null);
    const [stripExistingResume, setStripExistingResume] = useState(false);
    const [stripExistingOfferLetter, setStripExistingOfferLetter] = useState(false);
    const [resumeInputKey, setResumeInputKey] = useState(0);
    const [offerLetterInputKey, setOfferLetterInputKey] = useState(0);
    const [submitting, setSubmitting] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [detailDocUrls, setDetailDocUrls] = useState<{ resume?: string | null; offer_letter?: string | null }>({});
    const [resumeAutofillBaseForm, setResumeAutofillBaseForm] = useState<CreateCandidatePayload>(buildCandidateForm(initialData));
    const [createdCandidateRetryId, setCreatedCandidateRetryId] = useState<number | string | null>(null);
    /** Avoid wiping in-progress autofill/edits when the init effect re-runs for the same add/edit session. */
    const formInitSessionKeyRef = useRef<string | null>(null);
    /** Detail fetch finished for this session — allows retry after Strict Mode abort without re-resetting the form. */
    const detailFetchCompletedRef = useRef<string | null>(null);
    const lastBulkStepKeyRef = useRef<string | null>(null);
    const backdropPointerDownRef = useRef(false);
    const onCloseRef = useRef(onClose);
    const bulkCancelRef = useRef(bulkContext?.onCancel);
    onCloseRef.current = onClose;
    bulkCancelRef.current = bulkContext?.onCancel;
    const flowDiagnosticsRef = useRef<ResumeFlowDiagnostics>({});
    const isBulkImport = Boolean(bulkContext);

    const {
        parsingResume,
        resumeAutofillInfo,
        resumeAutofillError,
        setResumeAutofillInfo,
        setResumeAutofillError,
        markResumeFieldEdited,
        resetAutofillTracking,
        clearResumeAutofill,
        cancelResumeParse,
        beginResumeFileChange,
        startResumeAutofill,
    } = useResumeAutofill({
        form,
        setForm,
        autofillBaseForm: resumeAutofillBaseForm,
        flowDiagnosticsRef,
    });

    const {
        resumePreviewUrl,
        resumePreviewSandboxed,
        resumePreviewLoading,
        showResumePreview,
        openResumePreview: openResumePreviewInner,
        dismissResumePreview,
    } = useResumeInlinePreview({
        onError: (message) => setResumeAutofillError(message),
    });

    /** Per-row job link (bulk import); re-seeded when advancing to another candidate step */
    const [bulkLinkLeadId, setBulkLinkLeadId] = useState<number | ''>('');
    const [bulkLinkJobId, setBulkLinkJobId] = useState<number | ''>('');

    /** Manual add/edit: job postings available for linking (jobs-first, not all CRM leads). */
    const [linkableJobs, setLinkableJobs] = useState<Job[]>([]);
    const [linkableJobsLoading, setLinkableJobsLoading] = useState(false);
    const [linkableJobsError, setLinkableJobsError] = useState<string | null>(null);
    const [coordinatorOptions, setCoordinatorOptions] = useState<JobOwner[]>([]);
    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);
    const [jobLinkRows, setJobLinkRows] = useState<JobLinkRow[]>(() => [createEmptyJobLinkRow()]);
    const [detailLinksLoadState, setDetailLinksLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
    const jobLinksTouchedRef = useRef(false);
    const pendingLeadJobFetchRef = useRef<Set<number>>(new Set());
    const linkableLeadOptions = useMemo(() => buildLeadOptionsFromJobs(linkableJobs), [linkableJobs]);

    const handleJobLinkRowsChange = useCallback((rows: JobLinkRow[]) => {
        jobLinksTouchedRef.current = true;
        setJobLinkRows(rows);
    }, []);

    const dismissResumePreviewRef = useRef(dismissResumePreview);
    dismissResumePreviewRef.current = dismissResumePreview;

    const logFlowDiagnostics = useCallback(() => {
        if (SHOW_RESUME_FLOW_DIAGNOSTICS) {
            console.debug('resume_flow_diagnostics', flowDiagnosticsRef.current);
        }
    }, []);

    const closeOrCancel = useCallback(() => {
        if (submitting) return;
        if (parsingResume) {
            cancelResumeParse();
        }
        dismissResumePreviewRef.current();
        if (bulkCancelRef.current) bulkCancelRef.current();
        else onCloseRef.current();
    }, [cancelResumeParse, parsingResume, submitting]);

    const openResumePreview = useCallback(async () => {
        const savedHref =
            (detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume
                ? (detailDocUrls.resume ?? initialData?.resume ?? null)
                : null;
        if (!resumeFile && !savedHref) return;
        await openResumePreviewInner({ file: resumeFile, savedHref });
    }, [
        openResumePreviewInner,
        detailDocUrls.resume,
        initialData?.resume,
        resumeFile,
        stripExistingResume,
    ]);

    const openResumeInNewTabFallback = useCallback(() => {
        const savedHref =
            (detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume
                ? (detailDocUrls.resume ?? initialData?.resume ?? null)
                : null;
        void openDocumentInNewTab({
            file: resumeFile,
            savedHref,
        });
    }, [detailDocUrls.resume, initialData?.resume, resumeFile, stripExistingResume]);

    useEffect(() => {
        const hasSaved = Boolean((detailDocUrls.resume ?? initialData?.resume) && !stripExistingResume);
        if (!resumeFile && !hasSaved) {
            dismissResumePreviewRef.current();
        }
    }, [
        detailDocUrls.resume,
        initialData?.resume,
        resumeFile,
        stripExistingResume,
    ]);

    useEffect(() => {
        if (isBulkImport) return;
        const sessionKey = String(initialData?.id ?? 'new');

        if (formInitSessionKeyRef.current !== sessionKey) {
            formInitSessionKeyRef.current = sessionKey;
            detailFetchCompletedRef.current = null;

            const baseline = buildCandidateForm(initialData);
            setForm(baseline);
            setResumeAutofillBaseForm(baseline);
            resetChipInputs();
            setResumeFile(null);
            setOfferLetterFile(null);
            setStripExistingResume(false);
            setStripExistingOfferLetter(false);
            resetAutofillTracking();
            setCreatedCandidateRetryId(null);
            setErrors({});
            setJobLinkRows([createEmptyJobLinkRow()]);
            setDetailLinksLoadState('idle');
            jobLinksTouchedRef.current = false;
        }

        if (!initialData?.id) {
            setLoadingDetail(false);
            setDetailLinksLoadState('idle');
            return;
        }

        if (detailFetchCompletedRef.current === sessionKey) {
            setLoadingDetail(false);
            return;
        }

        let cancelled = false;
        setLoadingDetail(true);
        setDetailLinksLoadState('loading');

        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) {
                    const baseline = buildCandidateForm(c);
                    setForm(baseline);
                    setResumeAutofillBaseForm(baseline);
                    const postings = c.linked_job_postings ?? [];
                    if (postings.length > 0) {
                        setJobLinkRows(
                            postings.map((posting) => ({
                                id: createJobLinkRowId(),
                                leadId: posting.lead_id,
                                jobId: posting.job_description_id,
                                coordinatorId: posting.candidate_coordinator_id ?? '',
                                readOnly: posting.is_linkable === false,
                                companyLabel: posting.company_name,
                                jobTitleLabel: posting.job_title,
                                coordinatorLabel: posting.candidate_coordinator
                                    ? getJobOwnerDisplay(posting.candidate_coordinator).compactLabel
                                    : undefined,
                                status: posting.status,
                                isArchived: posting.is_archived,
                            })),
                        );
                    } else {
                        setJobLinkRows([createEmptyJobLinkRow()]);
                    }
                    jobLinksTouchedRef.current = false;
                    setDetailLinksLoadState('loaded');
                    detailFetchCompletedRef.current = sessionKey;
                }
            } catch {
                if (!cancelled) {
                    setDetailLinksLoadState('error');
                    detailFetchCompletedRef.current = null;
                }
            } finally {
                if (!cancelled) setLoadingDetail(false);
            }
        })();

        // Depend on candidate id only: `initialData` is often a new object reference each parent
        // render; re-running would clear company/job link state after the user selects a posting.
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialData?.id, isBulkImport, resetAutofillTracking]);

    useEffect(() => {
        if (isBulkImport) return;
        const controller = new AbortController();
        setCoordinatorsLoading(true);
        void (async () => {
            try {
                const members = await companiesService.getMembers({ signal: controller.signal });
                if (controller.signal.aborted) return;
                setCoordinatorOptions(
                    members
                        .map((row) => row.user)
                        .filter((user): user is JobOwner => Boolean(user?.id)),
                );
            } catch (e) {
                if (controller.signal.aborted || isAbortError(e)) return;
                setCoordinatorOptions([]);
            } finally {
                if (!controller.signal.aborted) setCoordinatorsLoading(false);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [isBulkImport]);

    useEffect(() => {
        if (isBulkImport) return;
        const controller = new AbortController();
        setLinkableJobsLoading(true);
        setLinkableJobsError(null);
        void (async () => {
            try {
                const jobs = await jobsService.listForLinking({ signal: controller.signal });
                if (controller.signal.aborted) return;
                setLinkableJobs(jobs);
                setLinkableJobsError(null);
            } catch (e) {
                if (controller.signal.aborted || isAbortError(e)) return;
                setLinkableJobs([]);
                setLinkableJobsError(getApiError(e) || 'Failed to load job postings.');
            } finally {
                if (!controller.signal.aborted) setLinkableJobsLoading(false);
            }
        })();
        return () => {
            controller.abort();
        };
    }, [isBulkImport]);

    /** If a selected client is missing from the cached job list, fetch that client's postings. */
    useEffect(() => {
        if (isBulkImport) return;
        const leadIds = [
            ...new Set(
                jobLinkRows
                    .filter((row) => !row.readOnly)
                    .map((row) => row.leadId)
                    .filter((id): id is number => id !== ''),
            ),
        ];
        for (const leadId of leadIds) {
            if (jobsForLeadId(linkableJobs, leadId).length > 0) continue;
            if (pendingLeadJobFetchRef.current.has(leadId)) continue;
            pendingLeadJobFetchRef.current.add(leadId);
            const controller = new AbortController();
            void (async () => {
                try {
                    const res = await jobsService.getJobs(
                        { lead_id: leadId, size: 100, status: 'open' },
                        { signal: controller.signal, timeout: 60_000 },
                    );
                    if (controller.signal.aborted) return;
                    const batch = res.results ?? [];
                    if (batch.length > 0) {
                        setLinkableJobs((prev) => mergeJobsByLead(prev, batch));
                    }
                } catch (e) {
                    if (controller.signal.aborted || isAbortError(e)) return;
                } finally {
                    pendingLeadJobFetchRef.current.delete(leadId);
                }
            })();
        }
    }, [isBulkImport, jobLinkRows, linkableJobs]);

    useEffect(() => {
        if (!bulkContext) return;
        const stepKey = bulkContext.stepKey;
        if (lastBulkStepKeyRef.current === stepKey) return;
        lastBulkStepKeyRef.current = stepKey;

        const hadResumePreviewOpen = showResumePreview;

        dismissResumePreview();

        setForm(bulkContext.initialForm);
        setResumeAutofillBaseForm(buildCandidateForm());
        resetChipInputs();
        setResumeFile(bulkContext.fixedResumeFile);
        setOfferLetterFile(null);
        setStripExistingResume(false);
        setStripExistingOfferLetter(false);
        setResumeInputKey((k) => k + 1);
        setOfferLetterInputKey(0);
        resetAutofillTracking();
        setResumeAutofillInfo(bulkContext.parseInfoMessage);
        setResumeAutofillError(bulkContext.parseErrorBanner);
        setCreatedCandidateRetryId(null);
        setErrors({});
        setLoadingDetail(false);
        setDetailDocUrls({});

        if (hadResumePreviewOpen && bulkContext.fixedResumeFile) {
            void openResumePreviewInner({ file: bulkContext.fixedResumeFile });
        }
        // Intentionally only stepKey: `bulkContext` is a new object every parent render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bulkContext?.stepKey]);

    const bulkPrevStepKeyRef = useRef<string | undefined>(undefined);

    useEffect(() => {
        const bjl = bulkContext?.bulkJobLink;
        const sk = bulkContext?.stepKey;
        if (!bulkContext || !bjl || !sk) {
            bulkPrevStepKeyRef.current = undefined;
            setBulkLinkLeadId('');
            setBulkLinkJobId('');
            return;
        }
        const sd = bjl.sessionDefaults;
        const nextL = sd.leadId != null ? sd.leadId : '';
        const nextJ = sd.jobDescriptionId != null ? sd.jobDescriptionId : '';
        const prevSk = bulkPrevStepKeyRef.current;
        bulkPrevStepKeyRef.current = sk;

        const advancedToNewRow = prevSk !== undefined && prevSk !== sk;

        if (advancedToNewRow) {
            setBulkLinkLeadId(nextL);
            setBulkLinkJobId(nextJ);
            return;
        }

        if (prevSk === undefined && (nextL !== '' || nextJ !== '')) {
            setBulkLinkLeadId(nextL);
            setBulkLinkJobId(nextJ);
            return;
        }

        setBulkLinkLeadId((p) => (p === '' && nextL !== '' ? nextL : p));
        setBulkLinkJobId((p) => (p === '' && nextJ !== '' ? nextJ : p));
    }, [
        bulkContext?.bulkJobLink?.sessionDefaults.jobDescriptionId,
        bulkContext?.bulkJobLink?.sessionDefaults.leadId,
        bulkContext?.stepKey,
    ]);

    useEffect(() => {
        if (bulkContext) {
            setDetailDocUrls({});
            return;
        }
        if (!initialData?.id) {
            setDetailDocUrls({});
            return;
        }
        let cancelled = false;
        (async () => {
            try {
                const c = await candidateService.getCandidate(initialData.id);
                if (!cancelled) {
                    setDetailDocUrls({
                        resume: c.resume ?? null,
                        offer_letter: c.offer_letter ?? null,
                    });
                }
            } catch {
                if (!cancelled) setDetailDocUrls({});
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [initialData?.id, bulkContext]);

    const {
        secondaryEmailInput,
        setSecondaryEmailInput,
        skillInput,
        setSkillInput,
        tagInput,
        setTagInput,
        resetChipInputs,
        upd,
        blurValidate,
        addSkill,
        addTag,
        addSecondaryEmail,
    } = useAddCandidateChipInputs({
        form,
        setForm,
        setErrors,
        onFieldEdited: markResumeFieldEdited,
    });

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        const errs = validateCandidateForm(form, secondaryEmailInput);
        if (Object.keys(errs).length) {
            setErrors(errs as Record<string, string>);
            return;
        }
        if (!bulkContext) {
            const incompleteJobRow = jobLinkRows.some((row) => row.leadId !== '' && row.jobId === '');
            if (incompleteJobRow) {
                setErrors({
                    job_description_ids: 'Select a job title for each company, or clear the company field.',
                });
                return;
            }
        }
        if (bulkContext) {
            const em = form.primary_email.trim().toLowerCase();
            if (em && bulkContext.priorVerifiedLowerEmails.includes(em)) {
                setErrors((p) => ({
                    ...p,
                    primary_email: 'This email is already used by another file in this import.',
                }));
                return;
            }
            setSubmitting(true);
            setErrors({});
            try {
                await bulkContext.onSaveAndNext({
                    form,
                    resumeFile: bulkContext.fixedResumeFile,
                    offerLetterFile,
                    ...(bulkContext.bulkJobLink && bulkLinkJobId !== ''
                        ? { jobDescriptionId: Number(bulkLinkJobId) }
                        : {}),
                });
            } catch (err) {
                const data = (err as { response?: { data?: unknown } })?.response?.data;
                const apiErrs: Record<string, string> = extractValidationFieldErrors(data);
                if (Object.keys(apiErrs).length === 0) {
                    apiErrs.general = getApiError(err) || 'Failed to save candidate.';
                }
                setErrors(apiErrs);
            } finally {
                setSubmitting(false);
            }
            return;
        }
        if (parsingResume) return;
        const isEdit = Boolean(initialData?.id);
        if (isEdit && detailLinksLoadState === 'error') {
            setErrors({
                job_description_ids: 'Could not load existing job links. Close and reopen this candidate, then try again.',
            });
            return;
        }
        setSubmitting(true);
        const shouldSyncJobLinks =
            !isEdit || (detailLinksLoadState === 'loaded' && jobLinksTouchedRef.current);
        const manualJobLink = buildJobLinkPayload(jobLinkRows, {
            isEdit,
            shouldSyncLinks: shouldSyncJobLinks,
        });
        const uploadStarted = Date.now();
        flowDiagnosticsRef.current = {
            ...flowDiagnosticsRef.current,
            upload_started_at: new Date(uploadStarted).toISOString(),
            upload_finished_at: undefined,
            upload_duration_ms: undefined,
            upload_failed: false,
        };
        try {
            const files =
                resumeFile || offerLetterFile
                    ? { resume: resumeFile || undefined, offer_letter: offerLetterFile || undefined }
                    : undefined;
            const documentClears =
                initialData && initialData.id
                    ? {
                          clearResume: stripExistingResume && !resumeFile,
                          clearOfferLetter: stripExistingOfferLetter && !offerLetterFile,
                      }
                    : undefined;
            if (initialData && initialData.id) {
                const updated = await candidateService.updateCandidate(
                    initialData.id,
                    { ...form, ...manualJobLink },
                    files,
                    documentClears,
                );
                onSuccess(updated as Candidate, true);
            } else if (createdCandidateRetryId) {
                const updated = await candidateService.updateCandidate(
                    createdCandidateRetryId,
                    { ...form, ...manualJobLink },
                    files,
                );
                setCreatedCandidateRetryId(null);
                onSuccess(updated as Candidate, false);
            } else {
                const created = await candidateService.createCandidate({ ...form, ...manualJobLink }, files);
                setCreatedCandidateRetryId(null);
                onSuccess(created as Candidate, false);
            }
            onClose();
        } catch (err) {
            const createdId = (err as CandidateCreateUploadError)?.createdCandidateId;
            if (createdId) {
                setCreatedCandidateRetryId(createdId);
            }
            flowDiagnosticsRef.current = {
                ...flowDiagnosticsRef.current,
                upload_failed: true,
            };
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const apiErrs: Record<string, string> = extractValidationFieldErrors(data);
            const failureMessage =
                resolveResumeUploadErrorMessage(err, {
                    file: resumeFile,
                    limits: resumeUploadLimits,
                    getApiError,
                }) || 'Failed to save candidate.';
            const status = (err as { response?: { status?: number } })?.response?.status;
            const resumeUploadAttempt = Boolean(resumeFile || offerLetterFile);
            const resumeLikelyCause =
                resumeUploadAttempt &&
                (status === 413 ||
                    status === 503 ||
                    isStorageConfigurationApiError(err) ||
                    isGenericResumeTooLargeApiMessage(failureMessage) ||
                    Boolean(apiErrs.resume));

            if (Object.keys(apiErrs).length === 0) {
                if (resumeLikelyCause && !createdId) {
                    apiErrs.resume = failureMessage;
                } else {
                    apiErrs.general = createdId
                        ? manualJobLink.candidate_job_links?.length
                            ? 'Candidate was saved, but linking to the selected job(s) failed. Fix the issue and save again.'
                            : 'Candidate was created, but document upload failed. Fix the issue and retry to update the same candidate.'
                        : failureMessage;
                }
            } else if (resumeLikelyCause && !apiErrs.resume) {
                apiErrs.resume = failureMessage;
            }
            if (manualJobLink.candidate_job_links?.length && createdId && !apiErrs.candidate_job_links) {
                apiErrs.candidate_job_links =
                    apiErrs.general || 'Could not link to the selected job(s). Save again to retry.';
            }
            setErrors(apiErrs);
        } finally {
            const uploadFinished = Date.now();
            flowDiagnosticsRef.current = {
                ...flowDiagnosticsRef.current,
                upload_finished_at: new Date(uploadFinished).toISOString(),
                upload_duration_ms: uploadFinished - uploadStarted,
            };
            logFlowDiagnostics();
            setSubmitting(false);
        }
    };

    const hasActiveSubmit = submitting;

    const blockImplicitSubmitOnEnter = (e: React.KeyboardEvent<HTMLFormElement>) => {
        if (e.key !== 'Enter') return;
        const target = e.target;
        if (!(target instanceof HTMLElement)) return;
        if (target instanceof HTMLTextAreaElement) return;
        if (target instanceof HTMLButtonElement) return;
        if (target instanceof HTMLInputElement) {
            const type = target.type;
            if (type === 'submit' || type === 'button') return;
        }
        e.preventDefault();
    };

    return (
        <div
            className={cn(
                'fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm',
                showResumePreview ? 'p-1.5 sm:p-2 md:p-3' : 'p-4'
            )}
            onPointerDown={(e) => {
                backdropPointerDownRef.current = e.target === e.currentTarget;
            }}
            onClick={(e) => {
                if (e.target !== e.currentTarget || !backdropPointerDownRef.current) return;
                closeOrCancel();
            }}
        >
            <div
                className={cn(
                    'bg-white rounded-2xl shadow-2xl w-full flex flex-col overflow-hidden',
                    showResumePreview
                        ? 'max-h-[min(96dvh,calc(100dvh-0.75rem))] h-[min(96dvh,calc(100dvh-0.75rem))] max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1rem)] rounded-xl md:rounded-2xl'
                        : 'max-w-2xl max-h-[92vh]'
                )}
                onClick={e => e.stopPropagation()}
            >
                <div
                    className={cn(
                        showResumePreview
                            ? 'grid flex-1 min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto]'
                            : 'flex flex-1 min-h-0 flex-col'
                    )}
                >
                <AddCandidateFormHeader
                    className={cn(
                        showResumePreview && 'col-span-full row-start-1 lg:col-span-2',
                    )}
                    title={
                        bulkContext
                            ? 'Bulk import'
                            : initialData
                              ? 'Edit Candidate'
                              : 'Add New Candidate'
                    }
                    subtitle={
                        bulkContext
                            ? `Review and edit each candidate before saving. ${bulkContext.indexLabel}`
                            : initialData
                              ? 'Update the candidate profile details'
                              : 'Fill in the details to create a candidate profile'
                    }
                    onClose={closeOrCancel}
                    closeDisabled={hasActiveSubmit}
                    headerExtra={
                        <>
                            {!bulkContext ? (
                                <div className="mt-3 space-y-1 border-t border-gray-100 pt-3">
                                    <p className="text-[11px] font-semibold text-gray-800">Company and job (optional)</p>
                                    <p className="text-[11px] text-gray-500">
                                        Link this candidate to one or more job postings when you save.
                                    </p>
                                    <MultiJobLinkSelectors
                                        rows={jobLinkRows}
                                        onChange={handleJobLinkRowsChange}
                                        jobs={linkableJobs}
                                        leads={linkableLeadOptions}
                                        coordinatorOptions={coordinatorOptions}
                                        coordinatorsLoading={coordinatorsLoading}
                                        jobsLoading={linkableJobsLoading}
                                        jobsError={linkableJobsError}
                                        disabled={submitting || parsingResume}
                                        error={errors.job_description_ids || errors.candidate_job_links || errors.general}
                                    />
                                    {!linkableJobsLoading &&
                                        linkableLeadOptions.length === 0 &&
                                        !linkableJobsError && (
                                        <p className="text-xs text-amber-700">
                                            No job postings yet — create a job under Jobs, then link it here.
                                        </p>
                                    )}
                                </div>
                            ) : null}
                            {bulkContext?.bulkJobLink ? (
                                <div className="mt-3 space-y-1 border-t border-gray-100 pt-3">
                                    <p className="text-[11px] font-semibold text-gray-800">Company and job (optional)</p>
                                    <p className="text-[11px] text-gray-500">
                                        Link this candidate to a job posting when you save.
                                    </p>
                                    <BulkJobLinkSelectors
                                        compact
                                        jobs={bulkContext.bulkJobLink.availableJobs}
                                        leadId={bulkLinkLeadId}
                                        jobDescriptionId={bulkLinkJobId}
                                        onLeadChange={setBulkLinkLeadId}
                                        onJobChange={setBulkLinkJobId}
                                        disabled={submitting || parsingResume}
                                    />
                                    {bulkContext.bulkJobLink.availableJobs.length === 0 && (
                                        <p className="text-xs text-amber-700">
                                            Loading jobs or none available — you can save without linking, or wait for the list to load.
                                        </p>
                                    )}
                                </div>
                            ) : null}
                        </>
                    }
                    resumeSlot={
                        <ResumeUploadCard
                            file={resumeFile}
                            resumeUploadLimits={resumeUploadLimits}
                            lockAttachment={Boolean(bulkContext)}
                            disabled={submitting}
                            onPreview={openResumePreview}
                            previewLoading={resumePreviewLoading}
                            onLockedRemove={bulkContext ? bulkContext.onSkip : undefined}
                            onRejectedFile={(message) => {
                                setErrors((p) => ({ ...p, resume: message }));
                            }}
                            onFileChange={(f) => {
                                if (bulkContext) return;
                                dismissResumePreview();
                                const generation = beginResumeFileChange();
                                setResumeFile(f);
                                if (f) setStripExistingResume(false);
                                if (!f) {
                                    setResumeInputKey((k) => k + 1);
                                    clearResumeAutofill();
                                }
                                setResumeAutofillError(null);
                                if (f) setResumeAutofillInfo(null);
                                setErrors((p) => ({ ...p, resume: '' }));
                                if (f) startResumeAutofill(f, generation);
                            }}
                            savedUrl={detailDocUrls.resume ?? initialData?.resume}
                            stripSaved={stripExistingResume}
                            onStripSaved={() => setStripExistingResume(true)}
                            onCancelStrip={() => setStripExistingResume(false)}
                            error={errors.resume}
                            inputKey={resumeInputKey}
                        />
                    }
                />

                <form
                    id="add-candidate-form"
                    noValidate
                    onSubmit={handleSubmit}
                    onKeyDownCapture={blockImplicitSubmitOnEnter}
                    className={cn(
                        'flex min-h-0 flex-1 flex-col',
                        showResumePreview ? 'min-w-0 row-start-2 lg:col-start-1 lg:row-start-2' : '',
                    )}
                >
                    <AddCandidateFormBody
                        form={form}
                        errors={errors}
                        onUpdate={upd}
                        onBlurValidate={blurValidate}
                        secondaryEmailInput={secondaryEmailInput}
                        setSecondaryEmailInput={setSecondaryEmailInput}
                        onAddSecondaryEmail={addSecondaryEmail}
                        onClearSecondaryEmailInputError={() =>
                            setErrors((prev) => ({ ...prev, secondary_email_input: '' }))
                        }
                        skillInput={skillInput}
                        setSkillInput={setSkillInput}
                        tagInput={tagInput}
                        setTagInput={setTagInput}
                        onAddSkill={addSkill}
                        onAddTag={addTag}
                        offerLetterFile={offerLetterFile}
                        onOfferLetterChange={(f) => {
                            setOfferLetterFile(f);
                            if (f) setStripExistingOfferLetter(false);
                            if (!f) setOfferLetterInputKey((k) => k + 1);
                            setErrors((p) => ({ ...p, offer_letter: '' }));
                        }}
                        savedOfferLetterUrl={detailDocUrls.offer_letter ?? initialData?.offer_letter}
                        stripOfferLetter={stripExistingOfferLetter}
                        onStripOfferLetter={() => setStripExistingOfferLetter(true)}
                        offerLetterInputKey={offerLetterInputKey}
                        offerLetterError={errors.offer_letter}
                        isEdit={Boolean(initialData)}
                        banners={
                            <>
                                {errors.general ? (
                                    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
                                        {errors.general}
                                    </div>
                                ) : null}
                                {loadingDetail ? (
                                    <div role="status" className="rounded-lg border border-purple-100 bg-purple-50 p-3 text-sm text-purple-700">
                                        Loading full candidate details...
                                    </div>
                                ) : null}
                                <ResumeAutofillBanners
                                    parsingResume={parsingResume}
                                    resumeAutofillInfo={resumeAutofillInfo}
                                    resumeAutofillError={resumeAutofillError}
                                    onCancelParse={cancelResumeParse}
                                />
                            </>
                        }
                    />
                </form>

                {showResumePreview ? (
                    <ResumePreviewPane
                        previewUrl={resumePreviewUrl}
                        loading={resumePreviewLoading}
                        sandboxed={resumePreviewSandboxed}
                        resumeFile={resumeFile}
                        savedHref={detailDocUrls.resume ?? initialData?.resume}
                        onDismiss={dismissResumePreview}
                        onOpenInNewTab={openResumeInNewTabFallback}
                    />
                ) : null}

                {/* Footer */}
                {bulkContext ? (
                    <div
                        className={cn(
                            'flex w-full shrink-0 flex-wrap gap-2 rounded-b-2xl border-t border-gray-100 bg-white px-6 py-4',
                            showResumePreview &&
                                'min-w-0 col-span-full row-start-4 lg:col-span-1 lg:col-start-1 lg:row-start-3 lg:rounded-none lg:rounded-bl-2xl',
                        )}
                    >
                        <button
                            type="button"
                            onClick={closeOrCancel}
                            disabled={hasActiveSubmit}
                            className="min-w-[5rem] flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        {bulkContext.showBack && (
                        <button
                            type="button"
                            onClick={bulkContext.onBack}
                            disabled={submitting}
                            className="min-w-[5rem] flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 border border-gray-200 text-sm font-medium text-gray-700 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                        >
                            <ChevronLeft className="h-4 w-4" />
                            Back
                        </button>
                        )}
                        <button
                            type="button"
                            onClick={bulkContext.onSkip}
                            disabled={submitting}
                            className="min-w-[5rem] flex-1 py-2.5 border border-gray-200 text-sm font-medium text-gray-600 rounded-lg hover:bg-gray-50 transition disabled:opacity-50"
                        >
                            Skip
                        </button>
                        <button
                            type="submit"
                            form="add-candidate-form"
                            disabled={submitting || parsingResume}
                            className="min-w-[6rem] flex-[1.2] py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 transition disabled:opacity-60"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    Saving…
                                </>
                            ) : bulkContext.isLast ? (
                                <>
                                    <Upload className="w-4 h-4" />
                                    Finish
                                </>
                            ) : (
                                <>Save &amp; Next</>
                            )}
                        </button>
                    </div>
                ) : (
                    <AddCandidateFormFooter
                        formId="add-candidate-form"
                        onCancel={closeOrCancel}
                        cancelDisabled={hasActiveSubmit}
                        submitDisabled={submitting || loadingDetail || parsingResume}
                        submitting={submitting}
                        submitBusy={parsingResume || loadingDetail}
                        busyLabel={parsingResume ? 'Parsing resume…' : loadingDetail ? 'Loading...' : undefined}
                        isEdit={Boolean(initialData)}
                        className={
                            showResumePreview
                                ? 'min-w-0 col-span-full row-start-4 lg:col-span-1 lg:col-start-1 lg:row-start-3 lg:rounded-none lg:rounded-bl-2xl'
                                : undefined
                        }
                    />
                )}
            </div>
        </div>
    </div>
    );
}
