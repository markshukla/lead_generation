'use client';

import type { ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { AddCandidateSectionTitle } from '@/modules/candidates/components/AddCandidate/addCandidateFormStyles';
import { CandidateDocumentSlot } from '@/modules/candidates/components/AddCandidate/CandidateDocumentSlot';

type DocumentsSectionProps = {
    offerLetterFile: File | null;
    onOfferLetterChange: (file: File | null) => void;
    savedOfferLetterUrl?: string | null;
    stripOfferLetter: boolean;
    onStripOfferLetter: () => void;
    offerLetterInputKey: number;
    offerLetterError?: string;
    isEdit?: boolean;
    onOfferLetterPreview?: () => void;
    /** When false, only offer letter is shown (resume lives in header). */
    showOfferLetter?: boolean;
    extraContent?: ReactNode;
};

export function DocumentsSection({
    offerLetterFile,
    onOfferLetterChange,
    savedOfferLetterUrl,
    stripOfferLetter,
    onStripOfferLetter,
    offerLetterInputKey,
    offerLetterError,
    isEdit,
    onOfferLetterPreview,
    showOfferLetter = true,
    extraContent,
}: DocumentsSectionProps) {
    if (!showOfferLetter && !extraContent) return null;

    return (
        <div>
            <AddCandidateSectionTitle title="Documents" />
            <div className="grid max-w-md grid-cols-1 gap-4">
                {showOfferLetter ? (
                    <CandidateDocumentSlot
                        label={
                            <>
                                <Upload className="h-3.5 w-3.5 text-purple-600" aria-hidden />
                                Offer letter
                            </>
                        }
                        file={offerLetterFile}
                        onFileChange={onOfferLetterChange}
                        savedUrl={savedOfferLetterUrl}
                        stripSaved={stripOfferLetter}
                        onStripSaved={onStripOfferLetter}
                        error={offerLetterError}
                        inputKey={offerLetterInputKey}
                        onPreview={onOfferLetterPreview}
                    />
                ) : null}
                {extraContent}
            </div>
            {isEdit && showOfferLetter ? (
                <p className="mt-3 text-[11px] text-gray-500">
                    Uploading a file replaces the existing document on save. Remove clears your selection or marks a
                    saved file for deletion when you save.
                </p>
            ) : null}
        </div>
    );
}
