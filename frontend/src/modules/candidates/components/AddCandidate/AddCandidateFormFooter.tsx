'use client';

import type { ReactNode } from 'react';
import { FileEdit, Loader2, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';

type AddCandidateFormFooterProps = {
    formId: string;
    onCancel: () => void;
    cancelDisabled?: boolean;
    submitDisabled?: boolean;
    submitting?: boolean;
    submitBusy?: boolean;
    isEdit?: boolean;
    submitLabel?: string;
    editLabel?: string;
    submittingLabel?: string;
    busyLabel?: string;
    className?: string;
    extraActions?: ReactNode;
};

export function AddCandidateFormFooter({
    formId,
    onCancel,
    cancelDisabled = false,
    submitDisabled = false,
    submitting = false,
    submitBusy = false,
    isEdit = false,
    submitLabel = 'Add Candidate',
    editLabel = 'Save Changes',
    submittingLabel = 'Saving...',
    busyLabel,
    className,
    extraActions,
}: AddCandidateFormFooterProps) {
    const showSpinner = submitting || submitBusy;
    const spinnerLabel = submitting ? submittingLabel : busyLabel ?? submittingLabel;

    return (
        <div
            className={cn(
                'flex w-full shrink-0 flex-wrap gap-2 rounded-b-2xl border-t border-gray-100 bg-white px-6 py-4',
                className,
            )}
        >
            <button
                type="button"
                onClick={onCancel}
                disabled={cancelDisabled}
                className="min-w-[5rem] flex-1 whitespace-nowrap rounded-lg border border-gray-200 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
            >
                Cancel
            </button>
            {extraActions}
            <button
                type="submit"
                form={formId}
                disabled={submitDisabled || showSpinner}
                className="flex min-w-[6rem] flex-[1.2] items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-purple-600 py-2.5 text-sm font-semibold text-white transition hover:bg-purple-700 disabled:opacity-60"
            >
                {showSpinner ? (
                    <>
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                        {spinnerLabel}
                    </>
                ) : isEdit ? (
                    <>
                        <FileEdit className="h-4 w-4" aria-hidden />
                        {editLabel}
                    </>
                ) : (
                    <>
                        <Plus className="h-4 w-4" aria-hidden />
                        {submitLabel}
                    </>
                )}
            </button>
        </div>
    );
}
