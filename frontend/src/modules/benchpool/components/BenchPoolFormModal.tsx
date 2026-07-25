'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ModalBackdrop } from '@/components/ui/ModalBackdrop';
import type { BenchPoolCandidate } from '@/modules/benchpool/services/benchpoolService';
import { benchpoolService } from '@/modules/benchpool/services/benchpoolService';
import { benchPoolPayloadFromForm, additionalInformationToText } from '@/modules/benchpool/utils/benchPoolFormUtils';
import { AddCandidateFormBody } from '@/modules/candidates/components/AddCandidate/AddCandidateFormBody';
import { AddCandidateFormFooter } from '@/modules/candidates/components/AddCandidate/AddCandidateFormFooter';
import { AddCandidateFormHeader } from '@/modules/candidates/components/AddCandidate/AddCandidateFormHeader';
import { AdditionalInformationSection } from '@/modules/benchpool/components/AdditionalInformationSection';
import { useAddCandidateChipInputs } from '@/modules/candidates/components/AddCandidate/useAddCandidateChipInputs';
import { ResumeAutofillBanners } from '@/modules/candidates/components/ResumeAutofillBanners';
import { ResumePreviewPane } from '@/modules/candidates/components/ResumePreviewPane';
import { useResumeAutofill } from '@/modules/candidates/hooks/useResumeAutofill';
import { useResumeInlinePreview } from '@/modules/candidates/hooks/useResumeInlinePreview';
import { buildCandidateForm } from '@/modules/candidates/candidateFormUtils';
import { ResumeUploadCard } from '@/modules/candidates/components/ResumeUploadCard';
import type { Candidate } from '@/modules/candidates/services/candidateService';
import {
    isValidEmail,
    validateCandidateForm,
} from '@/modules/candidates/validation/candidateValidation';
import { extractValidationFieldErrors, getApiError, isStorageConfigurationApiError } from '@/lib/apiUtils';
import { resolveMediaUrl } from '@/modules/candidates/utils/documentLink';
import { openDocumentInNewTab } from '@/modules/candidates/utils/documentPreview';
import { openResumeDocumentSafely } from '@/modules/candidates/utils/openResumeDocument';
import {
    isGenericResumeTooLargeApiMessage,
    resolveResumeUploadErrorMessage,
    validateResumeFileSize,
} from '@/modules/candidates/utils/resumeUploadValidation';
import { useResumeUploadLimits } from '@/hooks/useResumeUploadLimits';
import { cn } from '@/lib/utils';

const FORM_ID = 'benchpool-candidate-form';

export function BenchPoolFormModal({
    open,
    editing,
    onClose,
    onSaved,
}: {
    open: boolean;
    editing: BenchPoolCandidate | null;
    focusResume?: boolean;
    onClose: () => void;
    onSaved: (candidate: BenchPoolCandidate) => void;
}) {
    const isEdit = Boolean(editing);
    const [form, setForm] = useState(() => buildCandidateForm());
    const [autofillBaseForm, setAutofillBaseForm] = useState(() => buildCandidateForm());
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [resumeFile, setResumeFile] = useState<File | null>(null);
    const [offerLetterFile, setOfferLetterFile] = useState<File | null>(null);
    const [stripResume, setStripResume] = useState(false);
    const [stripOfferLetter, setStripOfferLetter] = useState(false);
    const [resumeInputKey, setResumeInputKey] = useState(0);
    const [offerLetterInputKey, setOfferLetterInputKey] = useState(0);
    const [savedDocUrls, setSavedDocUrls] = useState<{ resume?: string | null; offer_letter?: string | null }>({});
    const [additionalInformationText, setAdditionalInformationText] = useState('');
    const { data: resumeUploadLimits } = useResumeUploadLimits();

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
        autofillBaseForm,
    });

    const {
        resumePreviewUrl,
        resumePreviewSandboxed,
        resumePreviewLoading,
        showResumePreview,
        openResumePreview,
        dismissResumePreview,
    } = useResumeInlinePreview({
        onError: (message) => setResumeAutofillError(message),
    });

    const dismissResumePreviewRef = useRef(dismissResumePreview);
    dismissResumePreviewRef.current = dismissResumePreview;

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
        setErrors: setFieldErrors,
        onFieldEdited: markResumeFieldEdited,
    });

    const handleClose = useCallback(() => {
        if (saving) return;
        if (parsingResume) cancelResumeParse();
        dismissResumePreviewRef.current();
        onClose();
    }, [cancelResumeParse, onClose, parsingResume, saving]);

    useEffect(() => {
        if (!open) return;

        setFieldErrors({});
        setSubmitError(null);
        setResumeFile(null);
        setOfferLetterFile(null);
        setStripResume(false);
        setStripOfferLetter(false);
        setResumeInputKey((key) => key + 1);
        setOfferLetterInputKey((key) => key + 1);
        resetAutofillTracking();
        dismissResumePreviewRef.current();
        resetChipInputs();
        setAdditionalInformationText('');

        if (!editing) {
            const baseline = buildCandidateForm();
            setForm(baseline);
            setAutofillBaseForm(baseline);
            setSavedDocUrls({});
            setLoadingDetail(false);
            return;
        }

        let cancelled = false;
        setLoadingDetail(true);
        void benchpoolService
            .getCandidate(editing.id)
            .then((detail) => {
                if (cancelled) return;
                const baseline = buildCandidateForm(detail as Partial<Candidate>);
                setForm(baseline);
                setAutofillBaseForm(baseline);
                setAdditionalInformationText(additionalInformationToText(detail.additional_information));
                setSavedDocUrls({
                    resume: detail.resume ?? null,
                    offer_letter: detail.offer_letter ?? null,
                });
            })
            .catch(() => {
                if (cancelled) return;
                const baseline = buildCandidateForm(editing as Partial<Candidate>);
                setForm(baseline);
                setAutofillBaseForm(baseline);
                setAdditionalInformationText(additionalInformationToText(editing.additional_information));
                setSavedDocUrls({
                    resume: editing.resume ?? null,
                    offer_letter: editing.offer_letter ?? null,
                });
                toast.error('Could not load full candidate details. Showing list data.');
            })
            .finally(() => {
                if (!cancelled) setLoadingDetail(false);
            });

        return () => {
            cancelled = true;
        };
    }, [open, editing, resetAutofillTracking, resetChipInputs]);

    useEffect(() => {
        const savedHref =
            (savedDocUrls.resume ?? editing?.resume) && !stripResume
                ? (savedDocUrls.resume ?? editing?.resume ?? null)
                : null;
        if (!resumeFile && !savedHref) {
            dismissResumePreviewRef.current();
        }
    }, [editing?.resume, resumeFile, savedDocUrls.resume, stripResume]);

    const savedResumeHref =
        (savedDocUrls.resume ?? editing?.resume) && !stripResume
            ? (savedDocUrls.resume ?? editing?.resume ?? null)
            : null;

    const handleResumePreview = useCallback(async () => {
        if (!resumeFile && !savedResumeHref) return;
        await openResumePreview({
            file: resumeFile,
            savedHref: savedResumeHref,
            savedAbsoluteUrl:
                savedResumeHref && editing
                    ? resolveMediaUrl(benchpoolService.resumeFileUrl(editing.id)) ?? undefined
                    : undefined,
        });
    }, [editing, openResumePreview, resumeFile, savedResumeHref]);

    const openResumeInNewTab = useCallback(() => {
        void openDocumentInNewTab({
            file: resumeFile,
            savedHref: savedResumeHref,
            savedAbsoluteUrl:
                savedResumeHref && editing
                    ? resolveMediaUrl(benchpoolService.resumeFileUrl(editing.id)) ?? undefined
                    : undefined,
        });
    }, [editing, resumeFile, savedResumeHref]);

    const handleOfferLetterPreview = () => {
        const savedHref = savedDocUrls.offer_letter ?? editing?.offer_letter;
        void openResumeDocumentSafely(
            {
                file: offerLetterFile,
                savedHref: savedHref && !stripOfferLetter ? savedHref : null,
            },
            (message) => toast.error(message),
        );
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (parsingResume) return;
        setSubmitError(null);

        const errors = validateCandidateForm(form, secondaryEmailInput);
        if (Object.keys(errors).length > 0) {
            setFieldErrors(errors);
            return;
        }
        if (!isValidEmail(form.primary_email.trim())) {
            setFieldErrors({ primary_email: 'Enter a valid email address.' });
            return;
        }
        if (resumeFile) {
            const sizeError = validateResumeFileSize(resumeFile, resumeUploadLimits);
            if (sizeError) {
                setFieldErrors((prev) => ({ ...prev, resume: sizeError }));
                return;
            }
        }

        setSaving(true);
        try {
            const payload = benchPoolPayloadFromForm(form, additionalInformationText);
            const files =
                resumeFile || offerLetterFile
                    ? { resume: resumeFile ?? undefined, offer_letter: offerLetterFile ?? undefined }
                    : undefined;
            const clears = {
                clearResume: stripResume && !resumeFile,
                clearOfferLetter: stripOfferLetter && !offerLetterFile,
            };

            const saved =
                isEdit && editing
                    ? await benchpoolService.updateCandidate(editing.id, payload, files, clears)
                    : await benchpoolService.createCandidate(payload, files);

            onSaved(saved);
            handleClose();
        } catch (err) {
            const data = (err as { response?: { data?: unknown } })?.response?.data;
            const apiFieldErrors = extractValidationFieldErrors(data);
            const failureMessage =
                resolveResumeUploadErrorMessage(err, {
                    file: resumeFile,
                    limits: resumeUploadLimits,
                    getApiError,
                }) || 'Failed to save candidate.';
            const status = (err as { response?: { status?: number } })?.response?.status;
            const resumeUploadAttempt = Boolean(resumeFile);
            const resumeLikelyCause =
                resumeUploadAttempt &&
                (status === 413 ||
                    status === 503 ||
                    isStorageConfigurationApiError(err) ||
                    isGenericResumeTooLargeApiMessage(failureMessage) ||
                    Boolean(apiFieldErrors.resume));

            if (apiFieldErrors.resume) {
                setFieldErrors((prev) => ({ ...prev, ...apiFieldErrors }));
                const otherFields = { ...apiFieldErrors };
                delete otherFields.resume;
                setSubmitError(Object.keys(otherFields).length > 0 ? failureMessage : null);
            } else if (resumeLikelyCause) {
                setFieldErrors((prev) => ({ ...prev, resume: failureMessage }));
                setSubmitError(Object.keys(apiFieldErrors).length > 0 ? failureMessage : null);
            } else if (Object.keys(apiFieldErrors).length > 0) {
                setFieldErrors((prev) => ({ ...prev, ...apiFieldErrors }));
                setSubmitError(failureMessage);
            } else {
                setFieldErrors((prev) => {
                    const next = { ...prev };
                    delete next.resume;
                    return next;
                });
                setSubmitError(failureMessage);
            }
        } finally {
            setSaving(false);
        }
    };

    if (!open) return null;

    const title = isEdit ? 'Edit Candidate' : 'Add New Candidate';
    const subtitle = isEdit
        ? 'Update the candidate profile details'
        : 'Fill in the details to create a candidate profile';

    return (
        <ModalBackdrop
            onClose={handleClose}
            className={cn('z-[100] overflow-y-auto', showResumePreview ? 'p-1.5 sm:p-2 md:p-3' : 'p-4')}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="benchpool-form-title"
                className={cn(
                    'mx-auto flex w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl',
                    showResumePreview
                        ? 'max-h-[min(96dvh,calc(100dvh-0.75rem))] h-[min(96dvh,calc(100dvh-0.75rem))] max-w-[calc(100vw-0.75rem)] sm:max-w-[calc(100vw-1rem)] rounded-xl md:rounded-2xl'
                        : 'max-w-2xl max-h-[92vh]',
                )}
                onClick={(e) => e.stopPropagation()}
            >
                <div
                    className={cn(
                        showResumePreview
                            ? 'grid flex-1 min-h-0 grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)_auto]'
                            : 'flex flex-1 min-h-0 flex-col',
                    )}
                >
                    <AddCandidateFormHeader
                        className={cn(showResumePreview && 'col-span-full row-start-1 lg:col-span-2')}
                        title={title}
                        subtitle={subtitle}
                        onClose={handleClose}
                        closeDisabled={saving}
                        resumeSlot={
                            <ResumeUploadCard
                                file={resumeFile}
                                savedUrl={savedDocUrls.resume ?? editing?.resume}
                                stripSaved={stripResume}
                                onFileChange={(file) => {
                                    dismissResumePreview();
                                    const generation = beginResumeFileChange();
                                    setResumeFile(file);
                                    if (file) setStripResume(false);
                                    if (!file) {
                                        setResumeInputKey((key) => key + 1);
                                        clearResumeAutofill();
                                    }
                                    setResumeAutofillError(null);
                                    if (file) setResumeAutofillInfo(null);
                                    setFieldErrors((prev) => {
                                        const next = { ...prev };
                                        delete next.resume;
                                        return next;
                                    });
                                    setSubmitError(null);
                                    if (file) startResumeAutofill(file, generation);
                                }}
                                onStripSaved={() => setStripResume(true)}
                                onCancelStrip={() => setStripResume(false)}
                                onPreview={() => void handleResumePreview()}
                                previewLoading={resumePreviewLoading}
                                inputKey={resumeInputKey}
                                disabled={saving || loadingDetail || parsingResume}
                                resumeUploadLimits={resumeUploadLimits}
                                onRejectedFile={(message) => {
                                    setFieldErrors((prev) => ({ ...prev, resume: message }));
                                    setSubmitError(null);
                                }}
                                error={fieldErrors.resume}
                            />
                        }
                    />

                    <form
                        id={FORM_ID}
                        noValidate
                        onSubmit={(e) => void handleSubmit(e)}
                        className={cn(
                            'flex min-h-0 flex-1 flex-col',
                            showResumePreview ? 'min-w-0 row-start-2 lg:col-start-1 lg:row-start-2' : '',
                        )}
                    >
                        <AddCandidateFormBody
                            form={form}
                            errors={fieldErrors}
                            onUpdate={upd}
                            onBlurValidate={blurValidate}
                            secondaryEmailInput={secondaryEmailInput}
                            setSecondaryEmailInput={setSecondaryEmailInput}
                            onAddSecondaryEmail={addSecondaryEmail}
                            onClearSecondaryEmailInputError={() =>
                                setFieldErrors((prev) => ({ ...prev, secondary_email_input: '' }))
                            }
                            skillInput={skillInput}
                            setSkillInput={setSkillInput}
                            tagInput={tagInput}
                            setTagInput={setTagInput}
                            onAddSkill={addSkill}
                            onAddTag={addTag}
                            offerLetterFile={offerLetterFile}
                            onOfferLetterChange={(file) => {
                                setOfferLetterFile(file);
                                if (file) setStripOfferLetter(false);
                                if (!file) setOfferLetterInputKey((key) => key + 1);
                                setFieldErrors((prev) => ({ ...prev, offer_letter: '' }));
                            }}
                            savedOfferLetterUrl={savedDocUrls.offer_letter ?? editing?.offer_letter}
                            stripOfferLetter={stripOfferLetter}
                            onStripOfferLetter={() => setStripOfferLetter(true)}
                            offerLetterInputKey={offerLetterInputKey}
                            offerLetterError={fieldErrors.offer_letter}
                            isEdit={isEdit}
                            onOfferLetterPreview={handleOfferLetterPreview}
                            extraSections={
                                <AdditionalInformationSection
                                    value={additionalInformationText}
                                    onChange={(value) => {
                                        setAdditionalInformationText(value);
                                        setFieldErrors((prev) => {
                                            const next = { ...prev };
                                            delete next.additional_information;
                                            return next;
                                        });
                                    }}
                                    error={fieldErrors.additional_information}
                                    disabled={saving || loadingDetail || parsingResume}
                                />
                            }
                            banners={
                                <>
                                    {submitError ? (
                                        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600">
                                            {submitError}
                                        </div>
                                    ) : null}
                                    {loadingDetail ? (
                                        <div
                                            role="status"
                                            className="rounded-lg border border-purple-100 bg-purple-50 p-3 text-sm text-purple-700"
                                        >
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
                            savedHref={savedResumeHref}
                            onDismiss={dismissResumePreview}
                            onOpenInNewTab={openResumeInNewTab}
                        />
                    ) : null}

                    <AddCandidateFormFooter
                        formId={FORM_ID}
                        onCancel={handleClose}
                        cancelDisabled={saving}
                        submitDisabled={loadingDetail || parsingResume}
                        submitting={saving}
                        submitBusy={parsingResume || loadingDetail}
                        busyLabel={parsingResume ? 'Parsing resume…' : loadingDetail ? 'Loading...' : undefined}
                        isEdit={isEdit}
                        className={
                            showResumePreview
                                ? 'min-w-0 col-span-full row-start-4 lg:col-span-1 lg:col-start-1 lg:row-start-3 lg:rounded-none lg:rounded-bl-2xl'
                                : undefined
                        }
                    />
                </div>
            </div>
        </ModalBackdrop>
    );
}
